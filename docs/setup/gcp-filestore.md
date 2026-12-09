# GCP Filestore

Connect a Cloudflare Worker to a [Filestore](https://cloud.google.com/filestore) instance
through a [Workers VPC](https://developers.cloudflare.com/workers-vpc/) Network binding.

## Network

1. **Tunnel.** Run `cloudflared` (or a Cloudflare Mesh node) on a Compute Engine VM in the Filestore instance's VPC network.
   NFS traffic reaches Filestore from this VM.
2. **Firewall.** Allow TCP 111, 2046, 2049, and 2050 from the VM to the Filestore instance.
3. **Access control.** If the instance uses IP-based access control, allow the VM's IP.

## Worker

Bind the tunnel in your Wrangler config:

```toml
[[vpc_networks]]
binding = "FILESTORE"
tunnel_id = "<cloudflare-tunnel-id>"
remote = true

[vars]
FILESTORE_IP = "10.0.0.2"
```

Then connect with the binding:

```ts
import { authSys, connectNfs3 } from "enefes";

const nfs = await connectNfs3({
  host: env.FILESTORE_IP,
  connect: (address) => env.FILESTORE.connect(address),
  path: "/vol1",
  credential: authSys({ uid: 0, gid: 0 }),
});
```

- **Export path.** The path is the file share name, such as `/vol1`.
- **Credentials.** New file shares are owned by root without root squash, so `authSys({ uid: 0, gid: 0 })` works.
  Prefer a dedicated uid and gid that can read the files, and read-only access for the VM's IP.
- **Mount port (optional).** Run `rpcinfo -p <filestore-ip>` on the VM and pass the `mountd` port as `mountPort`
  to skip the portmapper lookup.
