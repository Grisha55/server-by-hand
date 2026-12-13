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
    'POST / HTTP/1.1\r\n' +
      'Host: localhost\r\n' +
      'Transfer-Encoding: chunked\r\n' +
      '\r\n' +
      '5\r\nHello\r\n',
  ),
);

console.log(parser9.parse());

parser9.push(Buffer.from('6\r\n World\r\n'));

console.log(parser9.parse());

parser.push(Buffer.from('0\r\n\r\n'));

const request3 = parser.parse();

console.log(request3.body.toString());
console.log(parser9.buffer.length);
