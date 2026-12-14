export class HTTPParser {
  constructor() {
    this.buffer = Buffer.alloc(0);
    this.state = "headers";
    this.chunks = [];
    this.headers = null;
    this.requestLine = null;
    this.transferEncodingHeaders = [];
    this.bodySize = 0;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
  }

  findHeadersEnd() {
    const separator = Buffer.from("\r\n\r\n");

    return this.buffer.indexOf(separator);
  }

  parseHeaders() {
    const MAX_HEADERS_SIZE = 16 * 1024;

    const headerEnd = this.findHeadersEnd();

    if (headerEnd === -1) {
      if (this.buffer.length > MAX_HEADERS_SIZE) {
        throw new Error("Headers too large");
      }

      return null;
    } else {
      if (headerEnd > MAX_HEADERS_SIZE) {
        throw new Error("Headers too large");
      }
    }

    const headers = this.buffer
      .subarray(0, headerEnd)
      .toString("utf8")
      .split("\r\n");

    if (
      headers.slice(1).some((h) => {
        const colonIndex = h.indexOf(":");

        return colonIndex <= 0;
      })
    ) {
      throw new Error("Invalid header");
    }

    if (
      headers
        .slice(1)
        .some((h) => !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(h.split(":")[0]))
    ) {
      throw new Error("Invalid header");
    }

    return headers;
  }

  parseRequestLine(line) {
    const parts = line.split(" ");

    if (parts.length !== 3) {
      throw new Error("Invalid request line");
    }

    const [method, path, version] = parts;

    if (!method || !path || !version) {
      throw new Error("Invalid request line");
    }

    if (version !== "HTTP/1.1") {
      throw new Error("Invalid version");
    }

    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(method)) {
      throw new Error("Invalid method");
    }

    if (!/^\/\S*$/.test(path)) {
      throw new Error("Invalid request target");
    }

    return {
      method,
      path,
      version,
    };
  }

  parse() {
    const MAX_BODY_SIZE = 10 * 1024 * 1024;

    if (this.state === "headers") {
      this.headers = this.parseHeaders();

      if (!this.headers) return null;

      const headerEnd = this.findHeadersEnd();
      const bodyStart = headerEnd + 4;

      const contentLengthHeaders = this.headers.filter((h) =>
        h.toLowerCase().startsWith("content-length:"),
      );

      const contentLengthValue = contentLengthHeaders[0]
        ? contentLengthHeaders[0].split(":")[1].trim()
        : "0";

      this.transferEncodingHeaders = this.headers.filter((h) =>
        h.toLowerCase().startsWith("transfer-encoding:"),
      );

      if (!/^\d+$/.test(contentLengthValue)) {
        throw new Error("Invalid Content-Length");
      }

      const contentLength = Number(contentLengthValue);

      if (contentLengthHeaders.length > 1) {
        throw new Error("Invalid request");
      }

      if (!Number.isSafeInteger(contentLength)) {
        throw new Error("Invalid Content-Length");
      }

      if (
        contentLengthHeaders.length > 0 &&
        this.transferEncodingHeaders.length > 0
      ) {
        throw new Error("Invalid request");
      }

      if (contentLength > MAX_BODY_SIZE) {
        throw new Error("Body too large");
      }

      this.requestLine = this.parseRequestLine(this.headers[0]);

      if (this.transferEncodingHeaders.length > 0) {
        if (this.transferEncodingHeaders.length > 1) {
          throw new Error("Incorrect headers");
        }

        const transferValue = this.transferEncodingHeaders[0]
          .split(":")[1]
          .toLowerCase()
          .trim();

        if (transferValue !== "chunked") {
          throw new Error("Transfer-Encoding header is incorrect");
        }

        this.buffer = this.buffer.subarray(bodyStart);

        this.chunks = [];
        this.state = "chunked-body";
      } else {
        const bodyBytes = this.buffer.length - bodyStart;

        if (bodyBytes < contentLength) return null;

        const body = this.buffer.subarray(bodyStart, bodyStart + contentLength);

        this.buffer = this.buffer.subarray(bodyStart + contentLength);

        return {
          requestLine: this.requestLine,
          headers: this.headers,
          body,
        };
      }
    }

    if (this.state === "chunked-body") {
      while (true) {
        const result = this.parseChunk();

        if (result === null) return null;

        if (result.done) {
          const body = Buffer.concat(this.chunks);

          const request = {
            requestLine: this.requestLine,
            headers: this.headers,
            body,
          };

          this.bodySize = 0;
          this.state = "headers";
          this.chunks = [];
          this.headers = null;
          this.requestLine = null;

          return request;
        }

        if (this.bodySize + result.data.length > MAX_BODY_SIZE) {
          throw new Error("Body too large");
        }

        this.bodySize += result.data.length;
        this.chunks.push(result.data);
      }
    }
  }

  parseChunkSize() {
    const firstSeparatorIdx = this.buffer.indexOf(Buffer.from("\r\n"));

    if (firstSeparatorIdx === -1) return null;

    const hexData = this.buffer.toString().slice(0, firstSeparatorIdx);
    const isValid = /^[0-9A-Fa-f]+$/.test(hexData);

    if (!isValid) {
      throw new Error("Invalid chunk size");
    }

    const num = parseInt(hexData, 16);

    if (!Number.isSafeInteger(num)) {
      throw new Error("Invalid chunk size");
    }

    return num;
  }

  parseChunk() {
    const chunkSize = this.parseChunkSize();

    if (chunkSize === null) return null;

    const firstSeparatorIdx = this.buffer.indexOf(Buffer.from("\r\n"));

    if (chunkSize === 0) {
      if (this.buffer.length >= firstSeparatorIdx + 4) {
        if (
          this.buffer
            .subarray(firstSeparatorIdx + 2, firstSeparatorIdx + 4)
            .equals(Buffer.from("\r\n"))
        ) {
          this.buffer = this.buffer.subarray(firstSeparatorIdx + 4);
          return { done: true, data: null };
        }
      }
    }

    const dataStart = firstSeparatorIdx + 2;
    const dataEnd = dataStart + chunkSize;
    const bufferSize = dataEnd + 2;

    if (this.buffer.length < bufferSize) return null;

    const chunkEnd = this.buffer.subarray(dataEnd, dataEnd + 2);

    if (!chunkEnd.equals(Buffer.from("\r\n"))) {
      throw new Error("Invalid chunk terminator");
    }

    const chunk = this.buffer.subarray(dataStart, dataEnd);

    this.buffer = this.buffer.subarray(bufferSize);

    return { done: false, data: chunk };
  }
}
