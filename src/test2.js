import { HttpResponse } from "./response.js";

const response = new HttpResponse(
  200,
  {
    "Content-Type": "text/plain",
    "Content-Length": "5",
  },
  "Hello",
);

const result = response.build();

console.log(result.toString());
console.log(result.length);
