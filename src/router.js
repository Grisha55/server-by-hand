import { HTTPResponse } from "./response.js";

export class Router {
  constructor() {
    this.routes = new Map();
  }

  get(path, handler) {
    this.routes.set(`GET ${path}`, handler);
  }

  post(path, handler) {
    this.routes.set(`POST ${path}`, handler);
  }

  handle(request) {
    const line = request.requestLine;
    const method = line.method;
    const path = line.path;
    const key = `${method} ${path}`;
    const handler = this.routes.get(key);

    const hasPath = [...this.routes.keys()].some((key) => {
      return key.endsWith(` ${path}`);
    });

    const allowedRoutes = [...this.routes.keys()].filter((key) => {
      return key.endsWith(` ${path}`);
    });

    const methods = allowedRoutes.map(r => r.split(' ')[0]);

    if (!hasPath) return new HTTPResponse(404, { "Content-Type": "text/plain" }, "Not found");

    if (!handler) return new HTTPResponse(405, {'Allow': methods.join(', ')}, 'Not allowed path');

    return handler(request);
  }
}
