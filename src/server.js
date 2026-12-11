import net from 'node:net';

const server = net.createServer((socket) => {
  socket.on('data', (chunk) => {
    socket.write(chunk);
  });
})

server.listen(8080, () => {
  console.log('Server is running on port 8080');
})
