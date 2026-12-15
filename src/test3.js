import { Router } from "./router.js";
import { HttpResponse } from "./response.js";

const router = new Router();

router.get("/users", (request) => {
  return new HttpResponse(
    200,
    { "Content-Type": "text/plain" },
    `Requested: ${request.requestLine.path}`,
  );
});

const request = {
  requestLine: {
    method: "GET",
    path: "/users",
    version: "HTTP/1.1",
  },
  headers: [],
  body: Buffer.alloc(0),
};

const response = router.handle(request);

console.log(response.build().toString());
