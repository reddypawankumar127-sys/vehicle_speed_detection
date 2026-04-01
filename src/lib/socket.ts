import { io } from "socket.io-client";

// In development, the socket server is the same as the dev server
// In production, it's also the same
export const socket = io();
