import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import MainLayout from './layouts/MainLayout';
import HomePage from './pages/HomePage';
import MatchCentrePage from './pages/MatchCentrePage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import PredictionsPage from './pages/PredictionsPage';
import ChatPage from './pages/ChatPage';
import AskMatchPage from './pages/AskMatchPage';
import AdminDashboardPage from './pages/AdminDashboardPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <MainLayout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/match/:matchId" element={<MatchCentrePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/predictions" element={<PredictionsPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/ask-ai" element={<AskMatchPage />} />
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MainLayout>
      </BrowserRouter>
    </AuthProvider>
  );
}

