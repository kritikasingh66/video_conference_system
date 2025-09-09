import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const app = express();
const server = createServer(app);

const io = new Server(server, { cors: { origin: "*" } });
const __dirname = dirname(fileURLToPath(import.meta.url));

app.use(express.static("public"));
app.get("/", (req, res) => {
  res.sendFile(join(__dirname, "app", "index.html"));
});

const rooms = {};

io.on("connection", (socket) => {
  console.log(`New connection: ${socket.id}`);

  socket.on("join-room", (room) => {
    if (!rooms[room]) rooms[room] = new Set();
    rooms[room].forEach((peerId) => io.to(peerId).emit("new-peer", socket.id));
    socket.emit("joined", Array.from(rooms[room]));
    rooms[room].add(socket.id);
    socket.join(room);
    socket.data.room = room;
    console.log(`${socket.id} joined room ${room}`);
  });

  socket.on("offer", ({ target, sdp }) =>
    io.to(target).emit("offer", { from: socket.id, sdp })
  );
  socket.on("answer", ({ target, sdp }) =>
    io.to(target).emit("answer", { from: socket.id, sdp })
  );
  socket.on("ice-candidate", ({ target, candidate }) =>
    io.to(target).emit("ice-candidate", { from: socket.id, candidate })
  );

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (room && rooms[room]) {
      rooms[room].delete(socket.id);
      socket.to(room).emit("peer-left", socket.id);
      if (rooms[room].size === 0) delete rooms[room];
    }
  });
});

server.listen(1800, () => {
  console.log("Server running on http://localhost:1800");
});
