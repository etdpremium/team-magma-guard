import { Routes, Route, Navigate } from 'react-router-dom';
import Auth from './pages/Auth.js';
import Pantau from './pages/Pantau.js';
import Evakuasi from './pages/Evakuasi.js';
import Admin from './pages/Admin.js';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Auth />} />
      <Route path="/daftar" element={<Navigate to="/" replace />} />
      <Route path="/masuk" element={<Navigate to="/" replace />} />
      <Route path="/pantau" element={<Pantau />} />
      <Route path="/evakuasi/:token" element={<Evakuasi />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
