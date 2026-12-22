import net from "node:net";
import { HTTPParser } from "./parse.js";
import { Router } from "./router.js";
import { HTTPResponse } from "./response.js";

const router = new Router();

router.get("/", () => {
  return new HTTPResponse(
    200,
    { "Content-Type": "text/plain" },
    "Hello from server",
  );
});

router.get("/users", () => {
  return new HTTPResponse(
    200,
    { "Content-Type": "application/json" },
    JSON.stringify([
      { id: 1, name: "Alex" },
      { id: 2, name: "John" },
    ]),
  );
});

const server = net.createServer((socket) => {
  const parser = new HTTPParser();

  let isBackpressured = false;
  let isClosing = false;

  function processRequest() {
    while (true) {
      const request = parser.parse();

      if (!request) break;

      const response = router.handle(request);
      const responseBuffer = response.build();

      const connectionHeader = request.headers.find((header) =>
        header.toLowerCase().startsWith("connection:"),
      );

      const shouldClose =
        connectionHeader?.split(":")[1].trim().toLowerCase() === "close";

      if (shouldClose) {
        isClosing = true;
        socket.end(responseBuffer);
        break;
      }

      const canContinue = socket.write(responseBuffer);

      if (!canContinue) {
        isBackpressured = true;
        socket.pause();

        socket.once("drain", () => {
          if (socket.destroyed) return;

          isBackpressured = false;
          socket.resume();
          processRequest();
        });

        break;
      }
    }
  }

  socket.on("data", (chunk) => {
    if (isClosing) return;

    parser.push(chunk);

    if (isBackpressured) return;

    processRequest();
  });
});

server.listen(8080, () => {
  console.log("Server is running on port 8080");
});
