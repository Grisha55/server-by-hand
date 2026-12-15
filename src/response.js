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
    if (Buffer.isBuffer(this.body)) {
      return this.body;
    } else if (typeof this.body === 'string') {
      return Buffer.from(this.body);
    } else {
      throw new Error('Invalid body type');
    }
  }

  build() {
    const resBody = this.buildBody();
    const bodyLength = resBody.length;

    this.headers['Content-Length'] = String(bodyLength);

    const statusLine = Buffer.from(this.buildStatusLine());
    const resHeaders = Buffer.from(this.buildHeaders() + '\r\n');
    return Buffer.concat([statusLine, resHeaders, resBody]);
  }
}
