import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import Hls from "hls.js";
import { Loader2 } from "lucide-react";
import { cachingLoader, vodWindow, isCodecError, HEVC_HELP } from "../lib/vodCache";

// Plays recordings as HLS. The playlist carries EXT-X-PROGRAM-DATE-TIME for every file, which
// we parse ourselves to map player position <-> wall-clock time (gaps are skipped over).

type Frag = { pos: number; dur: number; pdt: number };

function parsePlaylist(text: string): Frag[] {
  const frags: Frag[] = [];
  let pos = 0;
  let pdt = 0;
  let inFile = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) {
      pdt = Date.parse(line.slice(25));
      inFile = 0;
    } else if (line.startsWith("#EXTINF:")) {
      const dur = parseFloat(line.slice(8));
      frags.push({ pos, dur, pdt: pdt + inFile * 1000 });
      pos += dur;
      inFile += dur;
    }
  }
  return frags;
}

function posToTime(frags: Frag[], pos: number) {
  let lo = 0;
  let hi = frags.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frags[mid].pos <= pos) lo = mid;
    else hi = mid - 1;
  }
  const f = frags[lo];
  return f ? f.pdt + (pos - f.pos) * 1000 : 0;
}

function timeToPos(frags: Frag[], t: number) {
  for (const f of frags) {
    if (t < f.pdt) return f.pos; // in a gap: jump to the next recording
    if (t < f.pdt + f.dur * 1000) return f.pos + (t - f.pdt) / 1000;
  }
  return null;
}

// Stops a video element for good and lets the browser free its decoder and buffers.
export function releaseVideo(v: HTMLVideoElement | null) {
  if (!v) return;
  v.pause();
  v.removeAttribute("src");
  v.load();
}

export type VodHandle = { video: HTMLVideoElement | null; toggle: () => void };

type Props = {
  camera: string;
  muted: boolean;
  // The browser refused to play with sound (no click on the page yet): now muted.
  onMutedByBrowser?: () => void;
  seek: { t: number; n: number }; // n changes to force a seek to the same time
  rate: number;
  onTime: (t: number) => void;
  onPlaying: (p: boolean) => void;
  onCaughtUp: () => void;
  onNoFootage: (t: number) => void;
};

export const VodPlayer = forwardRef<VodHandle, Props>(function VodPlayer({ camera, muted, onMutedByBrowser, seek, rate, onTime, onPlaying, onCaughtUp, onNoFootage }, ref) {
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const win = useRef<{ from: number; to: number; frags: Frag[] } | null>(null);
  const loadSeq = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(true);
  // Something went wrong and the player is starting over by itself.
  const [trouble, setTrouble] = useState(false);
  const [codec, setCodec] = useState(false);
  const retries = useRef(0);
  const stallTimer = useRef(0);
  const cb = useRef({ onTime, onPlaying, onCaughtUp, onNoFootage, onMutedByBrowser });
  cb.current = { onTime, onPlaying, onCaughtUp, onNoFootage, onMutedByBrowser };

  // Play, falling back to muted when the browser blocks sound (e.g. a link opened
  // directly), instead of sitting paused.
  const play = () => {
    const v = video.current;
    v?.play().catch((e: Error) => {
      if (e.name !== "NotAllowedError" || v.muted) return;
      v.muted = true;
      cb.current.onMutedByBrowser?.();
      v.play().catch(() => {});
    });
  };

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);

  useImperativeHandle(ref, () => ({
    video: video.current,
    toggle: () => {
      const v = video.current;
      if (!v) return;
      if (v.paused) play();
      else v.pause();
    },
  }));

  // Load a window of recordings around time t and start playing at t. The window is
  // small enough for Sentinel to answer at once, and moving past its end loads the next.
  const load = async (t: number) => {
    const v = video.current;
    if (!v) return;
    const seq = ++loadSeq.current;
    setCodec(false);
    pending.current?.abort();
    pending.current = null;
    setLoading(true);
    window.clearTimeout(stallTimer.current);
    const { from, to, url } = vodWindow(camera, t);
    const stale = () => seq !== loadSeq.current;
    // Where t is in the playlist, or nothing recorded there (then move on).
    const place = (frags: Frag[]) => {
      const pos = frags.length ? timeToPos(frags, t) : null;
      if (pos === null) {
        setLoading(false);
        cb.current.onNoFootage(t);
        return null;
      }
      win.current = { from, to, frags };
      return pos;
    };

    if (Hls.isSupported()) {
      // hls.js fetches the playlist itself (once); its fragments carry the wall-clock
      // times, so there is no separate request for them.
      hls.current?.destroy();
      hls.current = null;
      const h = new Hls({
        loader: cachingLoader,
        autoStartLoad: false,
        startFragPrefetch: true,
        testBandwidth: false,
        // Recordings sit on a memory card that freezes for 10-60 s now and then; two
        // minutes loaded ahead (~15 MB, a second or two on the LAN) plays straight through.
        maxBufferLength: 120,
        maxMaxBufferLength: 120,
        backBufferLength: 30,
        enableWorker: true,
      });
      hls.current = h;
      h.once(Hls.Events.LEVEL_LOADED, (_e, data) => {
        if (stale()) return;
        const frags = data.details.fragments.map((f) => ({ pos: f.start, dur: f.duration, pdt: f.programDateTime ?? 0 }));
        const pos = place(frags);
        if (pos === null) {
          h.destroy();
          if (hls.current === h) hls.current = null;
          return;
        }
        v.playbackRate = rate;
        h.startLoad(pos);
        play();
      });
      h.on(Hls.Events.ERROR, (_e, data) => {
        if (stale()) return;
        // An empty playlist: nothing recorded in this window.
        if (data.details === Hls.ErrorDetails.LEVEL_EMPTY_ERROR) {
          h.destroy();
          if (hls.current === h) hls.current = null;
          place([]);
          return;
        }
        // The browser can't decode this camera's video: retrying won't change that.
        if (isCodecError(data.details)) {
          h.destroy();
          if (hls.current === h) hls.current = null;
          setCodec(true);
          return;
        }
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && retries.current < 2) {
          retries.current++;
          h.recoverMediaError();
          return;
        }
        // The playlist didn't arrive, a file is gone (retention removed it after the
        // playlist was made) or the connection dropped: start over from where we are with
        // a fresh playlist, instead of asking again and again for the same thing.
        const at = win.current?.from === from && v.currentTime > 0 ? posToTime(win.current.frags, v.currentTime) : t;
        h.destroy();
        if (hls.current === h) hls.current = null;
        restart(at, data.response?.code === 404 ? 0 : 1500);
      });
      win.current = null;
      h.attachMedia(v);
      h.loadSource(url);
      return;
    }

    // Safari: native HLS, and the playlist read here for the wall-clock times.
    const ac = new AbortController();
    pending.current = ac;
    let frags: Frag[];
    try {
      frags = parsePlaylist(await (await fetch(url, { cache: "no-store", signal: ac.signal })).text());
    } catch {
      frags = [];
    }
    // A newer load, or the player was closed while this one was on its way.
    if (stale() || ac.signal.aborted) return;
    const pos = place(frags);
    if (pos === null || !v.canPlayType("application/vnd.apple.mpegurl")) return;
    v.src = url;
    v.addEventListener(
      "loadedmetadata",
      () => {
        v.currentTime = pos;
        v.playbackRate = rate;
        play();
      },
      { once: true },
    );
  };

  // Start over at time `at` after a pause that grows while it keeps failing.
  const restart = (at: number, wait: number) => {
    const seq = loadSeq.current;
    retries.current++;
    if (retries.current > 1) setTrouble(true);
    const delay = retries.current > 3 ? Math.min(10_000, wait + retries.current * 1000) : wait;
    window.setTimeout(() => seq === loadSeq.current && load(at), delay);
  };

  // Waiting for data for long with nothing arriving: the load is stuck somewhere (a
  // dropped connection that never errors). Start over from the same moment. Not sooner:
  // a slow answer is usually the recordings card freezing, and starting over only asks
  // the frozen card again and throws away what was loaded.
  const watchStall = () => {
    window.clearTimeout(stallTimer.current);
    const v = video.current;
    const w = win.current;
    if (!v || !w) return;
    const pos = v.currentTime;
    const seq = loadSeq.current;
    stallTimer.current = window.setTimeout(() => {
      if (seq !== loadSeq.current || v.paused || v.currentTime !== pos || v.readyState >= 3) return;
      hls.current?.destroy();
      hls.current = null;
      restart(posToTime(w.frags, pos), 0);
    }, 60_000);
  };

  // Seek requests: stay in the loaded window when possible.
  useEffect(() => {
    const w = win.current;
    const v = video.current;
    if (w && v && seek.t >= w.from + 20_000 && seek.t < w.to - 60_000) {
      const pos = timeToPos(w.frags, seek.t);
      if (pos !== null && pos < (w.frags.at(-1)!.pos + w.frags.at(-1)!.dur)) {
        v.currentTime = pos;
        play();
        return;
      }
    }
    load(seek.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek.t, seek.n, camera]);

  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate]);

  // Closing the player stops everything: the pending load, the stream and the element
  // itself, so nothing keeps playing (or downloading) in the background.
  useEffect(() => {
    const v = video.current;
    return () => {
      loadSeq.current++;
      window.clearTimeout(stallTimer.current);
      pending.current?.abort();
      hls.current?.destroy();
      hls.current = null;
      releaseVideo(v);
    };
  }, []);

  const onTimeUpdate = () => {
    const v = video.current;
    const w = win.current;
    if (!v || !w || !w.frags.length) return;
    cb.current.onTime(posToTime(w.frags, v.currentTime));
  };

  const onEnded = () => {
    const w = win.current;
    if (!w) return;
    const last = w.frags.at(-1)!;
    const endT = last.pdt + last.dur * 1000;
    if (Date.now() - endT < 20_000) cb.current.onCaughtUp();
    else load(endT + 100);
  };

  return (
    <div className="relative h-full w-full bg-black">
      <video
        ref={video}
        className="h-full w-full object-contain"
        playsInline
        onTimeUpdate={onTimeUpdate}
        onPlaying={() => {
          setLoading(false);
          setTrouble(false);
          retries.current = 0;
          window.clearTimeout(stallTimer.current);
          cb.current.onPlaying(true);
        }}
        onPause={() => cb.current.onPlaying(false)}
        onWaiting={() => {
          setLoading(true);
          watchStall();
        }}
        onSeeked={() => setLoading(false)}
        onEnded={onEnded}
      />
      {codec && <div className="absolute inset-0 flex items-center justify-center bg-ink-950/90 p-6 text-center text-sm text-slate-300">{HEVC_HELP}</div>}
      {loading && !codec && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-8 animate-spin text-white/70" />
          {trouble && <span className="absolute bottom-4 rounded-full bg-black/60 px-3 py-1 text-xs text-white/70">Connection trouble, retrying…</span>}
        </div>
      )}
    </div>
  );
});
