import React, { useEffect, useState, useRef } from 'react';
import { socket } from './lib/socket';
import { SpeedData, OverspeedAlert, Config } from './types';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  ReferenceLine
} from 'recharts';
import { 
  Gauge, 
  AlertTriangle, 
  History, 
  Settings, 
  Bell,
  Navigation,
  Clock,
  ShieldAlert,
  Smartphone,
  Volume2,
  VolumeX,
  MapPin,
  Play,
  Square,
  Zap,
  TrendingUp
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';

export default function App() {
  const [currentSpeed, setCurrentSpeed] = useState<number>(0);
  const [history, setHistory] = useState<SpeedData[]>([]);
  const [alerts, setAlerts] = useState<OverspeedAlert[]>([]);
  const [config, setConfig] = useState<Config>({ speedLimit: 80 });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [newLimit, setNewLimit] = useState(80);
  
  // Trip Stats
  const [maxSpeed, setMaxSpeed] = useState(0);
  const [avgSpeed, setAvgSpeed] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [tripDuration, setTripDuration] = useState(0);

  // Mobile Tracking State
  const [isTracking, setIsTracking] = useState(false);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gForce, setGForce] = useState({ x: 0, y: 0, z: 1 });
  const watchId = useRef<number | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    // Initial data fetch
    fetch('/api/history').then(res => res.json()).then(setHistory);
    fetch('/api/config').then(res => res.json()).then(data => {
      setConfig(data);
      setNewLimit(data.speedLimit);
    });

    // Socket listeners for remote viewing (parents)
    socket.on('speedUpdate', (data: SpeedData) => {
      if (!isTracking) {
        setCurrentSpeed(Math.round(data.speed));
        setHistory(prev => [...prev.slice(-49), data]);
      }
    });

    socket.on('overspeedAlert', (alert: OverspeedAlert) => {
      setAlerts(prev => [alert, ...prev.slice(0, 9)]);
      handleAlertFeedback(alert);
    });

    socket.on('configUpdate', (newConfig: Config) => {
      setConfig(newConfig);
    });

    // Request notification permission
    if (Notification.permission === 'default') {
      Notification.requestPermission();
    }

    const handleMotion = (event: DeviceMotionEvent) => {
      if (event.accelerationIncludingGravity) {
        setGForce({
          x: event.accelerationIncludingGravity.x || 0,
          y: event.accelerationIncludingGravity.y || 0,
          z: event.accelerationIncludingGravity.z || 0,
        });
      }
    };

    if (isTracking) {
      window.addEventListener('devicemotion', handleMotion);
      timerRef.current = window.setInterval(() => {
        setTripDuration(prev => prev + 1);
      }, 1000);
    }

    return () => {
      socket.off('speedUpdate');
      socket.off('overspeedAlert');
      socket.off('configUpdate');
      if (watchId.current) navigator.geolocation.clearWatch(watchId.current);
      if (timerRef.current) clearInterval(timerRef.current);
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [isTracking]);

  const handleAlertFeedback = (alert: OverspeedAlert) => {
    if (Notification.permission === 'granted') {
      new Notification('Overspeed Alert!', {
        body: `Speed ${alert.speed} km/h exceeded limit of ${alert.limit} km/h`,
        silent: !isAudioEnabled
      });
    }
    if (isAudioEnabled) playAlertSound();
  };

  const playAlertSound = () => {
    if (!audioContext.current) {
      audioContext.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioContext.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  };

  const toggleTracking = () => {
    if (isTracking) {
      if (watchId.current) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      setIsTracking(false);
      setGpsError(null);
      if (timerRef.current) clearInterval(timerRef.current);
    } else {
      if (!("geolocation" in navigator)) {
        setGpsError("Geolocation is not supported");
        return;
      }

      setIsTracking(true);
      setStartTime(Date.now());
      setTripDuration(0);
      setMaxSpeed(0);
      setAvgSpeed(0);
      
      watchId.current = navigator.geolocation.watchPosition(
        (position) => {
          const speedMs = position.coords.speed || 0;
          const speedKmh = Math.round(speedMs * 3.6);
          
          setCurrentSpeed(speedKmh);
          setMaxSpeed(prev => Math.max(prev, speedKmh));
          
          const data = { speed: speedKmh, timestamp: Date.now() };
          setHistory(prev => {
            const newHistory = [...prev.slice(-49), data];
            const sum = newHistory.reduce((acc, curr) => acc + curr.speed, 0);
            setAvgSpeed(Math.round(sum / newHistory.length));
            return newHistory;
          });

          fetch('/api/speed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ speed: speedKmh })
          });
        },
        (error) => {
          setGpsError(error.message);
          setIsTracking(false);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
      );
    }
  };

  const updateLimit = async () => {
    await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speedLimit: newLimit })
    });
    setIsSettingsOpen(false);
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#050505] text-white font-sans selection:bg-emerald-500/30">
      {/* Mobile-First Header */}
      <header className="border-b border-white/5 bg-black/80 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center border border-emerald-500/20">
              <Navigation className="w-6 h-6 text-emerald-500" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-none">V-MONITOR</h1>
              <p className="text-[10px] text-gray-500 font-bold tracking-[0.2em] mt-1 uppercase">Precision Tracking</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsAudioEnabled(!isAudioEnabled)}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${isAudioEnabled ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'}`}
            >
              {isAudioEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>
            <button 
              onClick={() => setIsSettingsOpen(true)}
              className="w-10 h-10 bg-white/5 hover:bg-white/10 rounded-xl flex items-center justify-center border border-white/10 transition-colors"
            >
              <Settings className="w-5 h-5 text-gray-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        
        {/* Main Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Speedometer Section */}
          <div className="lg:col-span-8 space-y-8">
            <section className="bg-[#0a0a0a] border border-white/5 rounded-[40px] p-10 relative overflow-hidden shadow-2xl">
              {/* Background Accents */}
              <div className="absolute -top-24 -right-24 w-96 h-96 bg-emerald-500/5 blur-[120px] rounded-full" />
              <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-emerald-500/5 blur-[120px] rounded-full" />
              
              <div className="relative z-10">
                <div className="flex items-center justify-between mb-8">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${isTracking ? 'bg-emerald-500 animate-pulse' : 'bg-gray-700'}`} />
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                      {isTracking ? 'Live Telemetry' : 'System Ready'}
                    </span>
                  </div>
                  
                  <button 
                    onClick={toggleTracking}
                    className={`flex items-center gap-3 px-8 py-4 rounded-2xl font-bold text-sm transition-all active:scale-95 ${
                      isTracking 
                      ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' 
                      : 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/20'
                    }`}
                  >
                    {isTracking ? <><Square className="w-4 h-4 fill-current" /> END TRIP</> : <><Play className="w-4 h-4 fill-current" /> START TRIP</>}
                  </button>
                </div>

                {gpsError && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-8 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center gap-3 text-red-500 text-sm font-medium"
                  >
                    <AlertTriangle className="w-5 h-5" />
                    {gpsError}
                  </motion.div>
                )}

                <div className="flex flex-col items-center justify-center py-12">
                  <div className="relative">
                    <motion.div 
                      key={currentSpeed}
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={`text-[12rem] font-black leading-none tabular-nums tracking-tighter ${
                        currentSpeed > config.speedLimit ? 'text-red-500' : 'text-white'
                      }`}
                    >
                      {currentSpeed}
                    </motion.div>
                    <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-2xl font-bold text-gray-600 tracking-widest">KM/H</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-12 border-t border-white/5">
                  <div className="space-y-1">
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Speed Limit</p>
                    <p className="text-2xl font-mono">{config.speedLimit}<span className="text-xs text-gray-600 ml-1">km/h</span></p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Max Speed</p>
                    <p className="text-2xl font-mono text-emerald-500">{maxSpeed}<span className="text-xs text-gray-600 ml-1">km/h</span></p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Avg Speed</p>
                    <p className="text-2xl font-mono text-blue-500">{avgSpeed}<span className="text-xs text-gray-600 ml-1">km/h</span></p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Duration</p>
                    <p className="text-2xl font-mono text-orange-500">{formatDuration(tripDuration)}</p>
                  </div>
                </div>
              </div>
            </section>

            {/* History Chart */}
            <section className="bg-[#0a0a0a] border border-white/5 rounded-[40px] p-8">
              <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-3">
                  <TrendingUp className="w-5 h-5 text-emerald-500" />
                  <h2 className="text-lg font-bold">Velocity Profile</h2>
                </div>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={history}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                    <XAxis dataKey="timestamp" hide />
                    <YAxis stroke="#ffffff20" fontSize={10} axisLine={false} tickLine={false} />
                    <ReferenceLine y={config.speedLimit} stroke="#ef4444" strokeDasharray="5 5" />
                    <Line 
                      type="monotone" 
                      dataKey="speed" 
                      stroke="#10b981" 
                      strokeWidth={4} 
                      dot={false}
                      animationDuration={300}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Sidebar */}
          <div className="lg:col-span-4 space-y-8">
            {/* Motion Sensors */}
            <section className="bg-[#0a0a0a] border border-white/5 rounded-[40px] p-8">
              <div className="flex items-center gap-3 mb-8">
                <Zap className="w-5 h-5 text-emerald-500" />
                <h2 className="text-lg font-bold">G-Force</h2>
              </div>
              
              <div className="flex items-center justify-center h-48 bg-black/40 rounded-3xl relative overflow-hidden">
                <div className="absolute inset-0 border border-white/5 pointer-events-none" />
                <div className="w-px h-full bg-white/5 absolute left-1/2" />
                <div className="h-px w-full bg-white/5 absolute top-1/2" />
                
                <motion.div 
                  animate={{ 
                    x: gForce.x * 6, 
                    y: gForce.y * 6 
                  }}
                  className="w-6 h-6 bg-emerald-500 rounded-full shadow-[0_0_30px_rgba(16,185,129,0.6)] z-10"
                />
                
                <div className="absolute bottom-4 left-4 text-[10px] text-gray-600 font-bold uppercase">Accelerometer</div>
              </div>

              <div className="grid grid-cols-3 gap-4 mt-6">
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-bold uppercase mb-1">X</p>
                  <p className="font-mono text-sm">{gForce.x.toFixed(1)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-bold uppercase mb-1">Y</p>
                  <p className="font-mono text-sm">{gForce.y.toFixed(1)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[10px] text-gray-500 font-bold uppercase mb-1">Z</p>
                  <p className="font-mono text-sm">{gForce.z.toFixed(1)}</p>
                </div>
              </div>
            </section>

            {/* Alert Center */}
            <section className="bg-[#0a0a0a] border border-white/5 rounded-[40px] p-8 flex flex-col min-h-[400px]">
              <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-3">
                  <Bell className="w-5 h-5 text-red-500" />
                  <h2 className="text-lg font-bold">Alerts</h2>
                </div>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto custom-scrollbar pr-2">
                <AnimatePresence initial={false}>
                  {alerts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-gray-600 text-center">
                      <ShieldAlert className="w-12 h-12 mb-4 opacity-10" />
                      <p className="text-sm font-medium">Safe Driving</p>
                      <p className="text-[10px] uppercase tracking-widest mt-1">No violations</p>
                    </div>
                  ) : (
                    alerts.map((alert) => (
                      <motion.div 
                        key={alert.timestamp}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="p-5 bg-red-500/5 border border-red-500/10 rounded-3xl space-y-2"
                      >
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] font-black text-red-500 uppercase tracking-widest">Violation</span>
                          <span className="text-[10px] text-gray-600 font-mono">{format(alert.timestamp, 'HH:mm:ss')}</span>
                        </div>
                        <p className="text-lg font-bold tabular-nums">{alert.speed} km/h</p>
                        <p className="text-[10px] text-gray-500 uppercase font-bold">Limit: {alert.limit} km/h</p>
                      </motion.div>
                    ))
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Settings Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSettingsOpen(false)}
              className="absolute inset-0 bg-black/90 backdrop-blur-md"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-[#0a0a0a] border border-white/10 rounded-[40px] p-10 shadow-2xl"
            >
              <h3 className="text-2xl font-bold mb-8">Configuration</h3>
              
              <div className="space-y-8">
                <div className="space-y-3">
                  <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">Speed Limit (km/h)</label>
                  <input 
                    type="number" 
                    value={newLimit}
                    onChange={(e) => setNewLimit(Number(e.target.value))}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 text-3xl font-mono focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>

                <div className="flex gap-4">
                  <button 
                    onClick={() => setIsSettingsOpen(false)}
                    className="flex-1 px-8 py-4 rounded-2xl bg-white/5 hover:bg-white/10 font-bold transition-colors"
                  >
                    CANCEL
                  </button>
                  <button 
                    onClick={updateLimit}
                    className="flex-1 px-8 py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-black font-bold transition-colors"
                  >
                    SAVE
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.05);
          border-radius: 10px;
        }
      `}} />
    </div>
  );
}
