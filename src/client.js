import net from "node:net";

const socket = net.connect({
  host: "localhost",
  port: 8080,
});

let responseBuffer = Buffer.alloc(0);
let headersParsed = false;
let contentLength = null;
let isChunked = false;
let isCloseDelimited = false;
let response = null;

let requestTimeout;

let responsesReceived = 0;

let isFinished = false;

function finish() {
  if (isFinished) return;

  isFinished = true;

  clearTimeout(requestTimeout);
}

// Методы запросов в порядке отправки
const requestMethods = ["GET"];
const expectedResponses = requestMethods.length;

socket.on("connect", () => {
  // Общий таймаут ожидания HTTP-ответа
  requestTimeout = setTimeout(() => {
    console.error("HTTP response timeout");
    socket.destroy();
  }, 10000);

  // Таймаут бездействия TCP-сокета
  socket.setTimeout(5000, () => {
    console.error("Socket inactivity timeout");
    socket.destroy();
  });

  socket.write(
    "GET /users HTTP/1.1\r\n" +
      "Host: localhost:8080\r\n" +
      "Connection: close\r\n" +
      "\r\n",
  );
});

socket.on("data", (chunk) => {
  if (isFinished) return;

  try {
    responseBuffer = Buffer.concat([responseBuffer, chunk]);

    while (true) {
      // Этап 1. Разбираем Headers
      if (!headersParsed) {
        const separatorIdx = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

        if (separatorIdx === -1) break;

        const headersBuffer = responseBuffer.subarray(0, separatorIdx);
        const lines = headersBuffer.toString().split("\r\n");

        const statusLine = lines[0];
        const [httpVersion, statusCode, ...statusTextParts] =
          statusLine.split(" ");

        const statusText = statusTextParts.join(" ");

        const headerLines = lines.slice(1);

        const headersArr = headerLines.map((line) => {
          const firstIdx = line.indexOf(":");

          if (firstIdx === -1) {
            throw new Error("Invalid response header");
          }

          const name = line.slice(0, firstIdx).trim();
          const value = line.slice(firstIdx + 1).trim();

          return { name, value };
        });

        if (
          httpVersion !== "HTTP/1.1" ||
          !/^\d{3}$/.test(statusCode) ||
          statusText.length === 0
        ) {
          throw new Error("Invalid HTTP status line");
        }

        response = {
          httpVersion,
          statusCode: Number(statusCode),
          statusText,
          headers: headersArr,
          body: null,
        };

        const isInformational =
          response.statusCode >= 100 &&
          response.statusCode <= 199 &&
          response.statusCode !== 101;

        if (isInformational) {
          responseBuffer = responseBuffer.subarray(separatorIdx + 4);
          response = null;

          continue;
        }

        // Определяем, должен ли ответ содержать Body
        const currentMethod = requestMethods[responsesReceived];

        if (!currentMethod) {
          throw new Error("Received unexpected HTTP response");
        }

        const hasNoBody =
          currentMethod === "HEAD" || [204, 304].includes(response.statusCode);

        if (hasNoBody) {
          response.body = Buffer.alloc(0);

          console.log(response);
          console.log("Body:", response.body.toString());

          responsesReceived++;

          responseBuffer = responseBuffer.subarray(separatorIdx + 4);

          headersParsed = false;
          contentLength = null;
          isChunked = false;
          isCloseDelimited = false;
          response = null;

          if (responsesReceived === expectedResponses) {
            finish();
            break;
          }

          continue;
        }

        const transferEncodingHeader = headersArr.find(
          (header) => header.name.toLowerCase() === "transfer-encoding",
        );

        const contentLengthHeader = headersArr.find(
          (header) => header.name.toLowerCase() === "content-length",
        );

        if (transferEncodingHeader && contentLengthHeader) {
          throw new Error(
            "Response cannot contain both Transfer-Encoding and Content-Length",
          );
        }

        if (transferEncodingHeader) {
          if (transferEncodingHeader.value.toLowerCase() !== "chunked") {
            throw new Error("Unsupported Transfer-Encoding");
          }

          isChunked = true;
          isCloseDelimited = false;
        } else if (contentLengthHeader) {
          contentLength = Number(contentLengthHeader.value);

          if (
            !/^\d+$/.test(contentLengthHeader.value) ||
            !Number.isSafeInteger(contentLength) ||
            contentLength < 0
          ) {
            throw new Error("Invalid Content-Length");
          }

          isChunked = false;
          isCloseDelimited = false;
        } else {
          isCloseDelimited = true;
        }

        headersParsed = true;

        // Удаляем Headers, оставляем только Body
        responseBuffer = responseBuffer.subarray(separatorIdx + 4);
      }

      // Этап 2. Проверяем полноту Body
      if (headersParsed) {
        // Close-delimited: ждём закрытия TCP-соединения
        if (isCloseDelimited) break;

        let body;
        let bodyEnd;

        if (isChunked) {
          const chunks = [];
          let position = 0;
          let isComplete = false;

          while (true) {
            // Ищем конец строки с размером chunk
            const chunkSizeEnd = responseBuffer.indexOf(
              Buffer.from("\r\n"),
              position,
            );

            if (chunkSizeEnd === -1) break;

            const chunkSizeHex = responseBuffer
              .subarray(position, chunkSizeEnd)
              .toString();

            if (!/^[0-9a-fA-F]+$/.test(chunkSizeHex)) {
              throw new Error("Invalid chunk size");
            }

            const chunkSize = Number.parseInt(chunkSizeHex, 16);

            if (!Number.isSafeInteger(chunkSize)) {
              throw new Error("Invalid chunk size");
            }

            const chunkStart = chunkSizeEnd + 2;

            // Нулевой chunk завершает Body
            if (chunkSize === 0) {
              if (responseBuffer.length < chunkStart + 2) break;

              if (
                responseBuffer[chunkStart] !== 13 ||
                responseBuffer[chunkStart + 1] !== 10
              ) {
                throw new Error("Invalid final chunk");
              }

              bodyEnd = chunkStart + 2;
              isComplete = true;
              break;
            }

            const chunkEnd = chunkStart + chunkSize;

            // Ждём, пока придёт весь chunk и завершающий CRLF
            if (responseBuffer.length < chunkEnd + 2) break;

            if (
              responseBuffer[chunkEnd] !== 13 ||
              responseBuffer[chunkEnd + 1] !== 10
            ) {
              throw new Error("Invalid chunk ending");
            }

            chunks.push(responseBuffer.subarray(chunkStart, chunkEnd));

            position = chunkEnd + 2;
          }

          if (!isComplete) break;

          body = Buffer.concat(chunks);
        } else {
          bodyEnd = contentLength;

          if (responseBuffer.length < bodyEnd) {
            break;
          }

          body = responseBuffer.subarray(0, bodyEnd);
        }

        response.body = body;

        console.log(response);
        console.log("Body:", response.body.toString());

        responsesReceived++;

        // Этап 3. Удаляем обработанный Body
        responseBuffer = responseBuffer.subarray(bodyEnd);

        // Этап 4. Сбрасываем состояние
        headersParsed = false;
        contentLength = null;
        isChunked = false;
        isCloseDelimited = false;
        response = null;

        if (responsesReceived === expectedResponses) {
          finish();
          break;
        }
      }
    }
  } catch (error) {
    finish();
    console.error("HTTP parsing error:", error.message);
    socket.destroy();
  }
});

socket.on("end", () => {
  // Close-delimited Body завершается при закрытии TCP-потока
  if (headersParsed && isCloseDelimited) {
    response.body = responseBuffer;

    console.log(response);
    console.log("Body:", response.body.toString());

    responsesReceived++;

    responseBuffer = Buffer.alloc(0);
    headersParsed = false;
    contentLength = null;
    isChunked = false;
    isCloseDelimited = false;
    response = null;
  } else if (headersParsed || responseBuffer.length > 0) {
    console.error("Connection closed before complete HTTP response");
  }

  if (responsesReceived !== expectedResponses) {
    console.error(
      `Expected ${expectedResponses} responses, received ${responsesReceived}`,
    );
  }

  finish();
});

socket.on("error", (error) => {
  finish();
  console.error("Socket error:", error.message);
});

socket.on("close", (hadError) => {
  finish();

  console.log("Socket closed. Had error:", hadError);
});
