# Newt (Pangolin tunnel)

Runs [Newt](https://github.com/fosrl/newt), the connector for a self-hosted Pangolin server.
Newt dials out to Pangolin, so it works behind CGNAT with no port forwarding.

1. In Pangolin, add a site of type Newt and copy its ID and secret.
2. Paste them here (endpoint stays `https://pangolin.sadik-hossain.com`) and start the add-on.
3. In Pangolin, add a resource such as `ha.sadik-hossain.com` with target `http://127.0.0.1:8123`.

The add-on uses the host network, so targets can be `127.0.0.1` or any address on your LAN.
