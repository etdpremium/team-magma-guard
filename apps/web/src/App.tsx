import { Routes, Route, Navigate } from 'react-router-dom';
import Landing from './pages/Landing.js';
import Daftar from './pages/Daftar.js';
import Masuk from './pages/Masuk.js';
import Pantau from './pages/Pantau.js';
import Evakuasi from './pages/Evakuasi.js';
import Admin from './pages/Admin.js';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/daftar" element={<Daftar />} />
      <Route path="/masuk" element={<Masuk />} />
      <Route path="/pantau" element={<Pantau />} />
      <Route path="/evakuasi/:token" element={<Evakuasi />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
