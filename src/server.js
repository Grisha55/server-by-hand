import net from "node:net";
import { HTTPParser } from "./parse.js";
import { HTTPResponse } from "./response.js";

const server = net.createServer((socket) => {
  const parser = new HTTPParser();

  socket.on("data", (chunk) => {
    parser.push(chunk);

    while (true) {
      const request = parser.parse();

      if (!request) break;

      const response = new HTTPResponse(
        200,
        { "Content-Type": "text/plain" },
        "Hello from server",
      );

      const connectionHeader = request.headers.find((header) =>
        header.toLowerCase().startsWith("connection:"),
      );

      const shouldClose =
        connectionHeader?.split(":")[1].trim().toLowerCase() === "close";

      if (shouldClose) {
        socket.end(response.build());
        break;
      }

      socket.write(response.build());
    }
  });
});

server.listen(8080, () => {
  console.log("Server is running on port 8080");
});
