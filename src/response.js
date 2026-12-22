const STATUS_CODES = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  404: "Not Found",
  405: "Method Not Allowed",
  500: "Internal Server Error",
};

export class HTTPResponse {
  constructor(statusCode, headers, body) {
    this.statusCode = statusCode;
    this.headers = headers;
    this.body = body;
    if (STATUS_CODES[statusCode]) {
      this.statusText = STATUS_CODES[statusCode];
    } else {
      throw new Error("Unknown status code");
    }
  }

  buildStatusLine() {
    return `HTTP/1.1 ${this.statusCode} ${this.statusText}\r\n`;
  }

  buildHeaders() {
    let result = "";

    for (const [key, value] of Object.entries(this.headers)) {
      result += `${key}: ${value}\r\n`;
    }

    return result;
  }

  buildBody() {
    const transferEncoding = Object.entries(this.headers).find(
      ([key, value]) => {
        return (
          key.toLowerCase() === "transfer-encoding" &&
          value.toLowerCase() === "chunked"
        );
      },
    );

    if (transferEncoding) {
      return this.buildChunkedBody(this.body);
    }

    if (Buffer.isBuffer(this.body)) {
      return this.body;
    } else if (typeof this.body === "string") {
      return Buffer.from(this.body);
    } else {
      throw new Error("Invalid body type");
    }
  }

  build() {
    const resBody = this.buildBody();
    const bodyLength = resBody.length;
    const transferEncoding = Object.entries(this.headers).find(
      ([key, value]) => {
        return (
          key.toLowerCase() === "transfer-encoding" &&
          value.toLowerCase() === "chunked"
        );
      },
    );

    if (!transferEncoding) {
      this.headers["Content-Length"] = String(bodyLength);
    } else {
      delete this.headers["Content-Length"];
    }

    const statusLine = Buffer.from(this.buildStatusLine());
    const resHeaders = Buffer.from(this.buildHeaders() + "\r\n");
    return Buffer.concat([statusLine, resHeaders, resBody]);
  }

  buildChunkedBody(chunks) {
    const res = [];

    for (const chunk of chunks) {
      const size = chunk.length.toString(16);
      const chunkHeader = Buffer.from(`${size}\r\n`);
      const chunkData = chunk;
      const chunkEnding = Buffer.from("\r\n");

      res.push(Buffer.concat([chunkHeader, chunkData, chunkEnding]));
    }

    res.push(Buffer.from("0\r\n\r\n"));
    
    return Buffer.concat(res);
  }
}
