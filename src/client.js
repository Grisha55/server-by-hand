import net from "node:net";
import fs from "node:fs";

const MAX_CHUNK_SIZE_LINE = 1024;
const MAX_TRAILERS_SIZE = 8 * 1024;

const socket = net.connect({
  host: "localhost",
  port: 8080,
});

const fileStream = fs.createWriteStream("./response.txt", {
  highWaterMark: 16 * 1024,
});

let responseBuffer = Buffer.alloc(0);

let headersParsed = false;
let bodyMode = null;
let remainingBodySize = null;

let chunkState = "size";
let remainingChunkSize = null;

let response = null;
let responseConnectionClose = false;

let requestTimeout;

let responsesReceived = 0;
let isFinished = false;
let isFailed = false;
let isPausedForBackpressure = false;
let socketEnded = false;

const requests = [
  { method: "GET", path: "/users" },
  { method: "GET", path: "/" },
];

const expectedResponses = requests.length;

function finish() {
  if (isFinished) return;

  isFinished = true;

  clearTimeout(requestTimeout);

  socket.end();
  fileStream.end();
}

function fail(message) {
  if (isFailed) return;

  isFailed = true;
  isFinished = true;

  clearTimeout(requestTimeout);

  console.error(message);

  socket.destroy();
  fileStream.destroy();
}

function sendRequest(index) {
  const request = requests[index];

  if (!request) {
    fail("Cannot send request: request does not exist");
    return;
  }

  socket.write(
    `${request.method} ${request.path} HTTP/1.1\r\n` +
      "Host: localhost:8080\r\n" +
      "Connection: keep-alive\r\n" +
      "\r\n",
  );
}

fileStream.on("finish", () => {
  console.log("HTTP client finished successfully");
});

function resetResponseState() {
  headersParsed = false;
  bodyMode = null;
  remainingBodySize = null;

  chunkState = "size";
  remainingChunkSize = null;

  response = null;
  responseConnectionClose = false;
}

function pauseForBackpressure() {
  if (isPausedForBackpressure) return;

  isPausedForBackpressure = true;

  socket.pause();

  console.log("Backpressure: socket paused");

  fileStream.once("drain", () => {
    if (isFinished || isFailed) return;

    isPausedForBackpressure = false;

    console.log("Backpressure: writable drained");

    processBuffer();

    if (isFinished || isPausedForBackpressure) return;

    if (socketEnded) {
      handleSocketEnd();
      return;
    }

    socket.resume();
  });
}

function writeBody(chunk) {
  if (chunk.length === 0) return;

  const canContinue = fileStream.write(chunk);

  if (!canContinue) {
    pauseForBackpressure();
  }
}

function completeResponse() {
  const shouldCloseConnection =
    responseConnectionClose || bodyMode === "close-delimited";

  console.log({
    ...response,
    body: "[streamed to response.txt]",
  });

  responsesReceived++;

  resetResponseState();

  if (responsesReceived >= expectedResponses) {
    finish();
    return;
  }

  if (shouldCloseConnection) {
    fail(
      `Connection cannot be reused: received ${responsesReceived} of ${expectedResponses} responses`,
    );

    return;
  }

  sendRequest(responsesReceived);
}

function parseHeaders() {
  const separatorIdx = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

  if (separatorIdx === -1) {
    if (responseBuffer.length > 16 * 1024) {
      throw new Error("Response headers too large");
    }

    return false;
  }

  if (separatorIdx > 16 * 1024) {
    throw new Error("Response headers too large");
  }

  const headersBuffer = responseBuffer.subarray(0, separatorIdx);
  const lines = headersBuffer.toString().split("\r\n");

  const statusLine = lines[0];

  const [httpVersion, statusCode, ...statusTextParts] = statusLine.split(" ");

  const statusText = statusTextParts.join(" ");

  if (
    httpVersion !== "HTTP/1.1" ||
    !/^\d{3}$/.test(statusCode) ||
    statusText.length === 0
  ) {
    throw new Error("Invalid HTTP status line");
  }

  const headers = lines.slice(1).map((line) => {
    const firstIdx = line.indexOf(":");

    if (firstIdx === -1) {
      throw new Error("Invalid response header");
    }

    const name = line.slice(0, firstIdx).trim();
    const value = line.slice(firstIdx + 1).trim();

    if (!name || !value) {
      throw new Error("Invalid response header");
    }

    return { name, value };
  });

  response = {
    httpVersion,
    statusCode: Number(statusCode),
    statusText,
    headers,
    body: null,
  };

  responseBuffer = responseBuffer.subarray(separatorIdx + 4);

  if (response.statusCode === 101) {
    throw new Error("HTTP protocol switching is not supported");
  }

  const isInformational =
    response.statusCode >= 100 && response.statusCode <= 199;

  if (isInformational) {
    response = null;
    return "informational";
  }

  const currentMethod = requests[responsesReceived]?.method;

  if (!currentMethod) {
    throw new Error("Received unexpected HTTP response");
  }

  const connectionHeader = headers.find(
    (header) => header.name.toLowerCase() === "connection",
  );

  responseConnectionClose = connectionHeader
    ? connectionHeader.value
        .toLowerCase()
        .split(",")
        .map((value) => value.trim())
        .includes("close")
    : false;

  const hasNoBody =
    currentMethod === "HEAD" || [204, 304].includes(response.statusCode);

  if (hasNoBody) {
    bodyMode = "none";
    return true;
  }

  const transferEncodingHeaders = headers.filter(
    (header) => header.name.toLowerCase() === "transfer-encoding",
  );

  const contentLengthHeaders = headers.filter(
    (header) => header.name.toLowerCase() === "content-length",
  );

  if (transferEncodingHeaders.length > 1 || contentLengthHeaders.length > 1) {
    throw new Error("Duplicate response framing headers");
  }

  if (transferEncodingHeaders.length && contentLengthHeaders.length) {
    throw new Error(
      "Response cannot contain both Transfer-Encoding and Content-Length",
    );
  }

  if (transferEncodingHeaders.length) {
    const transferEncoding = transferEncodingHeaders[0].value.toLowerCase();

    if (transferEncoding !== "chunked") {
      throw new Error("Unsupported Transfer-Encoding");
    }

    bodyMode = "chunked";
  } else if (contentLengthHeaders.length) {
    const value = contentLengthHeaders[0].value;

    const size = Number(value);

    if (!/^\d+$/.test(value) || !Number.isSafeInteger(size) || size < 0) {
      throw new Error("Invalid Content-Length");
    }

    bodyMode = "content-length";
    remainingBodySize = size;
  } else {
    bodyMode = "close-delimited";
  }

  headersParsed = true;

  return true;
}

function processContentLengthBody() {
  const bytesToWrite = Math.min(remainingBodySize, responseBuffer.length);

  if (bytesToWrite === 0) return false;

  const bodyChunk = responseBuffer.subarray(0, bytesToWrite);

  responseBuffer = responseBuffer.subarray(bytesToWrite);

  remainingBodySize -= bytesToWrite;

  writeBody(bodyChunk);

  return true;
}

function processChunkedBody() {
  while (!isFinished && !isPausedForBackpressure) {
    if (chunkState === "size") {
      const lineEnd = responseBuffer.indexOf(Buffer.from("\r\n"));

      if (lineEnd === -1) {
        if (responseBuffer.length > MAX_CHUNK_SIZE_LINE) {
          throw new Error("Chunk size line too large");
        }

        return false;
      }

      if (lineEnd > MAX_CHUNK_SIZE_LINE) {
        throw new Error("Chunk size line too large");
      }

      const sizeLine = responseBuffer.subarray(0, lineEnd).toString();

      const sizeValue = sizeLine.split(";")[0].trim();

      if (!/^[0-9a-fA-F]+$/.test(sizeValue)) {
        throw new Error("Invalid chunk size");
      }

      remainingChunkSize = Number.parseInt(sizeValue, 16);

      if (!Number.isSafeInteger(remainingChunkSize)) {
        throw new Error("Invalid chunk size");
      }

      responseBuffer = responseBuffer.subarray(lineEnd + 2);

      if (remainingChunkSize === 0) {
        chunkState = "trailers";
      } else {
        chunkState = "data";
      }

      continue;
    }

    if (chunkState === "data") {
      const bytesToWrite = Math.min(remainingChunkSize, responseBuffer.length);

      if (bytesToWrite === 0) return false;

      const bodyChunk = responseBuffer.subarray(0, bytesToWrite);

      responseBuffer = responseBuffer.subarray(bytesToWrite);

      remainingChunkSize -= bytesToWrite;

      writeBody(bodyChunk);

      if (remainingChunkSize === 0) {
        chunkState = "data-ending";
      }

      continue;
    }

    if (chunkState === "data-ending") {
      if (responseBuffer.length < 2) return false;

      if (responseBuffer[0] !== 13 || responseBuffer[1] !== 10) {
        throw new Error("Invalid chunk ending");
      }

      responseBuffer = responseBuffer.subarray(2);

      chunkState = "size";

      continue;
    }

    if (chunkState === "trailers") {
      // Пустая секция trailers: 0\r\n\r\n
      if (
        responseBuffer.length >= 2 &&
        responseBuffer[0] === 13 &&
        responseBuffer[1] === 10
      ) {
        responseBuffer = responseBuffer.subarray(2);

        return true;
      }

      const trailersEnd = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

      if (trailersEnd === -1) {
        if (responseBuffer.length > MAX_TRAILERS_SIZE) {
          throw new Error("Trailers section too large");
        }

        return false;
      }

      if (trailersEnd > MAX_TRAILERS_SIZE) {
        throw new Error("Trailers section too large");
      }

      const trailersBuffer = responseBuffer.subarray(0, trailersEnd);

      const trailerLines = trailersBuffer.toString().split("\r\n");

      for (const line of trailerLines) {
        const firstIdx = line.indexOf(":");

        if (firstIdx === -1) {
          throw new Error("Invalid trailer header");
        }

        const name = line.slice(0, firstIdx).trim();
        const forbiddenTrailerHeaders = [
          "content-length",
          "transfer-encoding",
          "host",
          "connection",
        ];

        if (forbiddenTrailerHeaders.includes(name.toLowerCase())) {
          throw new Error("Forbidden trailer header");
        }

        const value = line.slice(firstIdx + 1).trim();

        if (!name || !value) {
          throw new Error("Invalid trailer header");
        }
      }

      responseBuffer = responseBuffer.subarray(trailersEnd + 4);

      return true;
    }
  }

  return false;
}

function processBuffer() {
  if (isFinished || isPausedForBackpressure) return;

  try {
    while (!isFinished && !isPausedForBackpressure) {
      if (!headersParsed) {
        const result = parseHeaders();

        if (result === false) break;

        if (result === "informational") {
          continue;
        }

        if (bodyMode === "none") {
          completeResponse();
          continue;
        }
      }

      if (bodyMode === "content-length") {
        processContentLengthBody();

        if (isPausedForBackpressure) break;

        if (remainingBodySize > 0) break;

        completeResponse();

        continue;
      }

      if (bodyMode === "chunked") {
        const isComplete = processChunkedBody();

        if (isPausedForBackpressure) break;

        if (!isComplete) break;

        completeResponse();

        continue;
      }

      if (bodyMode === "close-delimited") {
        if (responseBuffer.length === 0) break;

        const bodyChunk = responseBuffer;

        responseBuffer = Buffer.alloc(0);

        writeBody(bodyChunk);

        break;
      }

      break;
    }
  } catch (error) {
    fail(`HTTP parsing error: ${error.message}`);
  }
}

function handleSocketEnd() {
  if (isFinished || isPausedForBackpressure) return;

  if (headersParsed && bodyMode === "close-delimited") {
    if (responseBuffer.length > 0) {
      const bodyChunk = responseBuffer;

      responseBuffer = Buffer.alloc(0);

      writeBody(bodyChunk);

      if (isPausedForBackpressure) return;
    }

    completeResponse();

    return;
  }

  if (headersParsed || responseBuffer.length > 0) {
    fail("Connection closed before complete HTTP response");
    return;
  }

  if (responsesReceived !== expectedResponses) {
    fail(
      `Connection closed unexpectedly: expected ${expectedResponses} responses, received ${responsesReceived}`,
    );

    return;
  }

  finish();
}

socket.on("connect", () => {
  requestTimeout = setTimeout(() => {
    fail("HTTP response timeout");
  }, 10000);

  socket.setTimeout(5000, () => {
    fail("Socket inactivity timeout");
  });

  sendRequest(0);
});

socket.on("data", (chunk) => {
  if (isFinished) return;

  responseBuffer = Buffer.concat([responseBuffer, chunk]);

  processBuffer();
});

socket.on("end", () => {
  socketEnded = true;

  handleSocketEnd();
});

socket.on("error", (error) => {
  fail(`Socket error: ${error.message}`);
});

socket.on("close", (hadError) => {
  if (!isFinished) {
    fail(
      `Connection closed unexpectedly: received ${responsesReceived} of ${expectedResponses} responses`,
    );
  }

  console.log("Socket closed. Had error:", hadError);
});

fileStream.on("error", (error) => {
  fail(`File stream error: ${error.message}`);
});
