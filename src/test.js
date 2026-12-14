import { HTTPParser } from "./parse.js";

const parser = new HTTPParser();

parser.push(Buffer.from("0\r\n\r\n"));

console.log(parser.parseChunk());
console.log(parser.buffer.length);

const parser2 = new HTTPParser();

parser2.push(Buffer.from("0\r\n"));

console.log(parser2.parseChunk());
console.log(JSON.stringify(parser2.buffer.toString()));

const parser3 = new HTTPParser();

parser3.push(Buffer.from("5\r\nHello\r\n"));

console.log(parser3.parseChunk());
console.log(parser3.buffer.length);

const parser4 = new HTTPParser();

parser4.push(Buffer.from("5\r\nHello\r\n6\r\n World\r\n0\r\n\r\n"));

console.log(parser4.parseChunk());
console.log(parser4.parseChunk());
console.log(parser4.parseChunk());
console.log(parser4.buffer.length);

const parser5 = new HTTPParser();

parser5.push(Buffer.from("5\r\nHel"));

console.log(parser5.parseChunk());
console.log(JSON.stringify(parser5.buffer.toString()));

const parser6 = new HTTPParser();

parser6.push(Buffer.from("5\r\nHel"));

console.log(parser6.parseChunk());

parser6.push(Buffer.from("lo\r\n"));

console.log(parser6.parseChunk());
console.log(parser6.buffer.length);

const parser7 = new HTTPParser();

parser7.push(
  Buffer.from(
    "POST / HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 5\r\n" +
      "\r\n" +
      "Hello",
  ),
);

const request = parser7.parse();

console.log(request.body.toString());
console.log(parser7.buffer.length);

const parser8 = new HTTPParser();

parser8.push(
  Buffer.from(
    "POST / HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Transfer-Encoding: chunked\r\n" +
      "\r\n" +
      "5\r\nHello\r\n" +
      "6\r\n World\r\n" +
      "0\r\n\r\n",
  ),
);

const request2 = parser8.parse();

console.log(request2.body.toString());
console.log(parser8.buffer.length);

const parser9 = new HTTPParser();

parser9.push(
  Buffer.from(
    "POST / HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Transfer-Encoding: chunked\r\n" +
      "\r\n" +
      "5\r\nHello\r\n",
  ),
);

console.log(parser9.parse());

parser9.push(Buffer.from("6\r\n World\r\n"));

console.log(parser9.parse());

parser.push(Buffer.from("0\r\n\r\n"));

const request3 = parser.parse();

console.log(request3.body.toString());
console.log(parser9.buffer.length);

const parser10 = new HTTPParser();

parser10.push(
  Buffer.from(
    "POST /first HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 5\r\n" +
      "\r\n" +
      "Hello" +
      "POST /second HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 5\r\n" +
      "\r\n" +
      "World",
  ),
);

const request4 = parser10.parse();

console.log(request4.requestLine);
console.log(request4.body.toString());
console.log(parser10.buffer.length);

const request5 = parser10.parse();

console.log(request5.requestLine);
console.log(request5.body.toString());
console.log(parser10.buffer.length);

const parser11 = new HTTPParser();

parser11.push(
  Buffer.from(
    "POST /first HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Transfer-Encoding: chunked\r\n" +
      "\r\n" +
      "5\r\nHello\r\n" +
      "0\r\n\r\n" +
      "POST /second HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 5\r\n" +
      "\r\n" +
      "World",
  ),
);

const request6 = parser11.parse();

console.log(request6.requestLine);
console.log(request6.body.toString());

const request7 = parser11.parse();

console.log(request7.requestLine);
console.log(request7.body.toString());

console.log(parser11.buffer.length);

const parser12 = new HTTPParser();

parser12.push(Buffer.from("POST /users HTTP/1.1\r\n" + "Host: localhost\r\n"));

console.log(parser12.parse());
console.log(parser12.buffer.toString());

const parser13 = new HTTPParser();

parser13.push(
  Buffer.from(
    "POST /users HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 10\r\n" +
      "\r\n" +
      "Hello",
  ),
);

console.log(parser13.parse());
console.log(parser13.buffer.toString());

const parser14 = new HTTPParser();

parser14.push(
  Buffer.from(
    "POST /users HTTP/1.1\r\n" +
      "Host: localhost\r\n" +
      "Content-Length: 10\r\n" +
      "\r\n" +
      "Hello",
  ),
);

console.log(parser14.parse());

parser14.push(Buffer.from("World"));

const request8 = parser14.parse();

console.log(request8.body.toString());
console.log(parser14.buffer.length);

// const parser15 = new HTTPParser();

// parser15.push(
//   Buffer.from(
//     "POST / HTTP/1.1\r\n" +
//       "Host: localhost\r\n" +
//       "Transfer-Encoding: chunked\r\n" +
//       "\r\n" +
//       "5\r\nHelloXX" +
//       "0\r\n\r\n",
//   ),
// );

// const request9 = parser15.parse();

// console.log(request9);

const parser16 = new HTTPParser();

parser16.push(
  Buffer.from("POST /users HTTP/1.1\r\n" + "Host: localhost\r\n" + "\r\n"),
);

const request10 = parser16.parse();

console.log(request10.requestLine);
console.log(request10.body.length);
console.log(parser10.buffer.length);
