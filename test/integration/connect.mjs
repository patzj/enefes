import { once } from "node:events";
import { createConnection } from "node:net";
import { Duplex } from "node:stream";
import { URL } from "node:url";

export function connect(address) {
  const { hostname, port } = new URL(`tcp://${address}`);
  // Compose publishes the portmapper on an unprivileged host port.
  const socket = createConnection({
    host: hostname,
    port: port === "111" ? 10111 : Number(port),
  });

  return {
    ...Duplex.toWeb(socket),
    opened: once(socket, "connect"),
    close: () => socket.destroy(),
  };
}
