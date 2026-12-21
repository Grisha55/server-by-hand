import net from "node:net";

const socket = net.connect({
  host: "localhost",
  port: 8080,
});

let responseBuffer = Buffer.alloc(0);
let headersParsed = false;
let contentLength = null;
let response = null;

let requestTimeout;

let responsesReceived = 0;
const expectedResponses = 2;

socket.on("connect", () => {
  // Общий таймаут ожидания всех HTTP-ответов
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
      "\r\n" +
      "GET / HTTP/1.1\r\n" +
      "Host: localhost:8080\r\n" +
      "Connection: close\r\n" +
      "\r\n",
  );
});

socket.on("data", (chunk) => {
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

      const contentLengthHeader = headersArr.find(
        (header) => header.name.toLowerCase() === "content-length",
      );

      if (!contentLengthHeader) {
        throw new Error("Content-Length header is missing");
      }

      contentLength = Number(contentLengthHeader.value);

      if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
        throw new Error("Invalid Content-Length");
      }

      response = {
        httpVersion,
        statusCode: Number(statusCode),
        statusText,
        headers: headersArr,
        body: null,
      };

      headersParsed = true;
    }

    // Этап 2. Проверяем полноту Body
    if (headersParsed) {
      const separatorIdx = responseBuffer.indexOf(Buffer.from("\r\n\r\n"));

      const bodyStart = separatorIdx + 4;
      const bodyEnd = bodyStart + contentLength;

      if (responseBuffer.length < bodyEnd) {
        break;
      }

      const body = responseBuffer.subarray(bodyStart, bodyEnd);

      response.body = body;

      console.log(response);
      console.log("Body:", response.body.toString());

      responsesReceived++;

      if (responsesReceived === expectedResponses) {
        clearTimeout(requestTimeout);
      }

      // Этап 3. Удаляем обработанный Response
      responseBuffer = responseBuffer.subarray(bodyEnd);

      // Этап 4. Сбрасываем состояние
      headersParsed = false;
      contentLength = null;
      response = null;
    }
  }
});

socket.on("end", () => {
  clearTimeout(requestTimeout);

  if (headersParsed || responseBuffer.length > 0) {
    console.error("Connection closed before complete HTTP response");
  } else if (responsesReceived !== expectedResponses) {
    console.error(
      `Expected ${expectedResponses} responses, received ${responsesReceived}`,
    );
  }
});

socket.on("error", (error) => {
  clearTimeout(requestTimeout);
  console.error("Socket error:", error.message);
});
