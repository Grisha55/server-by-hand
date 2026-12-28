import tls from "node:tls";

const MAX_HEADERS_SIZE = 16 * 1024;
const MAX_BODY_SIZE = 10 * 1024 * 1024;
const MAX_CHUNK_SIZE_LINE = 1024;
const MAX_TRAILERS_SIZE = 8 * 1024;

const socket = tls.connect({
  host: "example.com",
  port: 443,
  servername: "example.com",
});

let responseBuffer = Buffer.alloc(0);

let headersParsed = false;
let responseCompleted = false;

let statusCode = null;
let statusText = "";
let httpVersion = "";

let headers = [];

let bodyMode = null;
let contentLength = null;
let receivedBodySize = 0;

const bodyChunks = [];

let chunkState = "size";
let currentChunkSize = 0;

function fail(error) {
  if (responseCompleted) {
    return;
  }

  responseCompleted = true;

  console.error("HTTP client error:", error.message);

  socket.destroy();
}

function completeResponse() {
  if (responseCompleted) {
    return;
  }

  responseCompleted = true;

  const body = Buffer.concat(bodyChunks);

  console.log("\nHTTP response:");
  console.log({
    httpVersion,
    statusCode,
    statusText,
    headers,
  });

  console.log("\nBody:");
  console.log(body.toString());

  socket.end();
}

function appendBody(chunk) {
  receivedBodySize += chunk.length;

  if (receivedBodySize > MAX_BODY_SIZE) {
    throw new Error("Response body too large");
  }

  if (chunk.length > 0) {
    bodyChunks.push(chunk);
  }
}

function parseHeaders() {
  const separatorIdx = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

  if (separatorIdx === -1) {
    if (responseBuffer.length > MAX_HEADERS_SIZE) {
      throw new Error("Response headers too large");
    }

    return false;
  }

  if (separatorIdx > MAX_HEADERS_SIZE) {
    throw new Error("Response headers too large");
  }

  const headersBuffer = responseBuffer.subarray(0, separatorIdx);

  const lines = headersBuffer.toString("latin1").split("\r\n");

  const statusLine = lines.shift();

  const statusMatch = statusLine.match(/^(HTTP\/1\.[01]) (\d{3})(?: (.*))?$/);

  if (!statusMatch) {
    throw new Error("Invalid HTTP status line");
  }

  httpVersion = statusMatch[1];
  statusCode = Number(statusMatch[2]);
  statusText = statusMatch[3] ?? "";

  headers = [];

  for (const line of lines) {
    const separatorIdx = line.indexOf(":");

    if (separatorIdx <= 0) {
      throw new Error("Invalid HTTP header");
    }

    const name = line.slice(0, separatorIdx).trim();
    const value = line.slice(separatorIdx + 1).trim();

    if (!name || /[\s]/.test(name)) {
      throw new Error("Invalid HTTP header name");
    }

    headers.push({
      name: name.toLowerCase(),
      value,
    });
  }

  responseBuffer = responseBuffer.subarray(separatorIdx + 4);

  headersParsed = true;

  return true;
}

function getHeaderValues(name) {
  return headers
    .filter((header) => header.name === name)
    .map((header) => header.value);
}

function determineBodyMode() {
  const transferEncoding = getHeaderValues("transfer-encoding");

  const contentLengthValues = getHeaderValues("content-length");

  if (transferEncoding.length > 0 && contentLengthValues.length > 0) {
    throw new Error(
      "Response contains both Transfer-Encoding and Content-Length",
    );
  }

  if (
    (statusCode >= 100 && statusCode < 200) ||
    statusCode === 204 ||
    statusCode === 304
  ) {
    bodyMode = "none";
    return;
  }

  if (transferEncoding.length > 0) {
    const encodings = transferEncoding
      .join(",")
      .toLowerCase()
      .split(",")
      .map((value) => value.trim());

    if (encodings[encodings.length - 1] !== "chunked") {
      throw new Error("Unsupported Transfer-Encoding");
    }

    bodyMode = "chunked";
    return;
  }

  if (contentLengthValues.length > 0) {
    const values = contentLengthValues.flatMap((value) =>
      value.split(",").map((item) => item.trim()),
    );

    if (
      values.some((value) => !/^\d+$/.test(value)) ||
      values.some((value) => value !== values[0])
    ) {
      throw new Error("Invalid Content-Length");
    }

    contentLength = Number(values[0]);

    if (!Number.isSafeInteger(contentLength) || contentLength > MAX_BODY_SIZE) {
      throw new Error("Invalid or excessive Content-Length");
    }

    bodyMode = "content-length";
    return;
  }

  bodyMode = "close-delimited";
}

function parseContentLengthBody() {
  const remaining = contentLength - receivedBodySize;

  if (remaining === 0) {
    completeResponse();
    return;
  }

  const bytesToRead = Math.min(remaining, responseBuffer.length);

  if (bytesToRead === 0) {
    return;
  }

  const bodyChunk = responseBuffer.subarray(0, bytesToRead);

  appendBody(bodyChunk);

  responseBuffer = responseBuffer.subarray(bytesToRead);

  if (receivedBodySize === contentLength) {
    completeResponse();
  }
}

function parseChunkedBody() {
  while (!responseCompleted) {
    if (chunkState === "size") {
      const lineEndIdx = responseBuffer.indexOf(Buffer.from("\r\n"));

      if (lineEndIdx === -1) {
        if (responseBuffer.length > MAX_CHUNK_SIZE_LINE) {
          throw new Error("Chunk size line too large");
        }

        return;
      }

      if (lineEndIdx > MAX_CHUNK_SIZE_LINE) {
        throw new Error("Chunk size line too large");
      }

      const line = responseBuffer.subarray(0, lineEndIdx).toString("ascii");

      const sizeText = line.split(";")[0].trim();

      if (!/^[0-9a-fA-F]+$/.test(sizeText)) {
        throw new Error("Invalid chunk size");
      }

      currentChunkSize = Number.parseInt(sizeText, 16);

      if (!Number.isSafeInteger(currentChunkSize)) {
        throw new Error("Invalid chunk size");
      }

      responseBuffer = responseBuffer.subarray(lineEndIdx + 2);

      if (currentChunkSize === 0) {
        chunkState = "trailers";
      } else {
        if (receivedBodySize + currentChunkSize > MAX_BODY_SIZE) {
          throw new Error("Response body too large");
        }

        chunkState = "data";
      }

      continue;
    }

    if (chunkState === "data") {
      if (responseBuffer.length < currentChunkSize + 2) {
        return;
      }

      const bodyChunk = responseBuffer.subarray(0, currentChunkSize);

      const chunkSeparator = responseBuffer.subarray(
        currentChunkSize,
        currentChunkSize + 2,
      );

      if (chunkSeparator.toString() !== "\r\n") {
        throw new Error("Invalid chunk data separator");
      }

      appendBody(bodyChunk);

      responseBuffer = responseBuffer.subarray(currentChunkSize + 2);

      currentChunkSize = 0;
      chunkState = "size";

      continue;
    }

    if (chunkState === "trailers") {
      if (
        responseBuffer.length >= 2 &&
        responseBuffer.subarray(0, 2).toString() === "\r\n"
      ) {
        responseBuffer = responseBuffer.subarray(2);
        completeResponse();
        return;
      }

      const trailersEndIdx = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

      if (trailersEndIdx === -1) {
        if (responseBuffer.length > MAX_TRAILERS_SIZE) {
          throw new Error("Trailers too large");
        }

        return;
      }

      if (trailersEndIdx > MAX_TRAILERS_SIZE) {
        throw new Error("Trailers too large");
      }

      const trailerLines = responseBuffer
        .subarray(0, trailersEndIdx)
        .toString("latin1")
        .split("\r\n");

      for (const line of trailerLines) {
        const separatorIdx = line.indexOf(":");

        if (separatorIdx <= 0) {
          throw new Error("Invalid trailer");
        }

        const name = line.slice(0, separatorIdx).trim().toLowerCase();

        if (
          [
            "content-length",
            "transfer-encoding",
            "host",
            "connection",
          ].includes(name)
        ) {
          throw new Error("Forbidden trailer field");
        }
      }

      responseBuffer = responseBuffer.subarray(trailersEndIdx + 4);

      completeResponse();
      return;
    }
  }
}

function processResponse() {
  if (responseCompleted) {
    return;
  }

  if (!headersParsed) {
    const parsed = parseHeaders();

    if (!parsed) {
      return;
    }

    determineBodyMode();

    if (bodyMode === "none") {
      completeResponse();
      return;
    }
  }

  if (bodyMode === "content-length") {
    parseContentLengthBody();
    return;
  }

  if (bodyMode === "chunked") {
    parseChunkedBody();
    return;
  }

  if (bodyMode === "close-delimited") {
    appendBody(responseBuffer);

    responseBuffer = Buffer.alloc(0);
  }
}

socket.on("secureConnect", () => {
  console.log("Authorized:", socket.authorized);
  console.log("TLS protocol:", socket.getProtocol());
  console.log("Cipher:", socket.getCipher());

  if (!socket.authorized) {
    fail(
      new Error(
        socket.authorizationError ?? "TLS certificate is not authorized",
      ),
    );

    return;
  }

  const request = [
    "GET / HTTP/1.1",
    "Host: example.com",
    "Connection: close",
    "",
    "",
  ].join("\r\n");

  socket.write(request);
});

socket.on("data", (chunk) => {
  if (responseCompleted) {
    return;
  }

  responseBuffer = Buffer.concat([responseBuffer, chunk]);

  try {
    processResponse();
  } catch (error) {
    fail(error);
  }
});

socket.on("end", () => {
  if (responseCompleted) {
    return;
  }

  if (!headersParsed) {
    fail(new Error("Connection closed before headers were received"));
    return;
  }

  if (bodyMode === "close-delimited") {
    completeResponse();
    return;
  }

  if (bodyMode === "content-length") {
    fail(
      new Error(
        `Incomplete response body: expected ${contentLength} bytes, received ${receivedBodySize}`,
      ),
    );

    return;
  }

  if (bodyMode === "chunked") {
    fail(new Error("Incomplete chunked response"));
    return;
  }

  if (bodyMode === "none") {
    completeResponse();
  }
});

socket.on("close", (hadError) => {
  console.log("Socket closed. Had error:", hadError);
});

socket.on("error", (error) => {
  if (!responseCompleted) {
    fail(error);
  } else {
    console.error("TLS connection error:", error);
  }
});
