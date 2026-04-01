import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import cors from "cors";

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // Speed History Storage (In-memory for this demo)
  let speedHistory: { speed: number; timestamp: number }[] = [];
  let currentSpeedLimit = 80;

  // API Endpoint for ESP32 to send data
  app.post("/api/speed", (req, res) => {
    const { speed } = req.body;
    
    if (typeof speed !== 'number') {
      return res.status(400).json({ error: "Invalid speed data" });
    }

    const data = {
      speed,
      timestamp: Date.now()
    };

    speedHistory.push(data);
    // Keep last 100 records
    if (speedHistory.length > 100) speedHistory.shift();

    // Broadcast to all connected clients
    io.emit("speedUpdate", data);

    // Check for overspeeding
    if (speed > currentSpeedLimit) {
      io.emit("overspeedAlert", {
        speed,
        limit: currentSpeedLimit,
        timestamp: data.timestamp
      });
    }

    res.json({ success: true });
  });

  // Get configuration
  app.get("/api/config", (req, res) => {
    res.json({ speedLimit: currentSpeedLimit });
  });

  // Update configuration
  app.post("/api/config", (req, res) => {
    const { speedLimit } = req.body;
    if (typeof speedLimit === 'number') {
      currentSpeedLimit = speedLimit;
      io.emit("configUpdate", { speedLimit: currentSpeedLimit });
      return res.json({ success: true });
    }
    res.status(400).json({ error: "Invalid speed limit" });
  });

  // Get history
  app.get("/api/history", (req, res) => {
    res.json(speedHistory);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
