export interface SpeedData {
  speed: number;
  timestamp: number;
}

export interface OverspeedAlert {
  speed: number;
  limit: number;
  timestamp: number;
}

export interface Config {
  speedLimit: number;
}
