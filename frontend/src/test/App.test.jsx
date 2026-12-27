import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import MatchCard from '../components/MatchCard';
import BallPill from '../components/BallPill';
import LoginPage from '../pages/LoginPage';
import { AuthProvider } from '../context/AuthContext';

describe('Krikbuzz Live Frontend Components', () => {
  it('renders BallPill with correct label', () => {
    render(<BallPill label="6" />);
    expect(screen.getByText('6')).toBeInTheDocument();
  });

  it('renders MatchCard with live score, overs, and SIMULATOR badge', () => {
    const match = {
      matchId: 'demo-live-001',
      title: 'Mumbai Strikers vs Bengaluru Titans',
      series: 'Krikbuzz Live Demo League',
      format: 'T20',
      venue: 'Wankhede Stadium',
      status: 'live',
      source: 'simulator',
      statusText: 'Live • MST batting',
      teams: {
        teamA: { name: 'Mumbai Strikers', shortName: 'MST', color: '#0ea5e9' },
        teamB: { name: 'Bengaluru Titans', shortName: 'BLT', color: '#ef4444' },
      },
      currentScore: {
        battingTeam: 'Mumbai Strikers',
        runs: 72,
        wickets: 2,
        overs: '8.3',
        recentBalls: ['1', '4', '0', '6', 'W', '2'],
      },
    };

    render(
      <MemoryRouter>
        <MatchCard match={match} />
      </MemoryRouter>
    );

    expect(screen.getByText('Mumbai Strikers')).toBeInTheDocument();
    expect(screen.getByText('72/2')).toBeInTheDocument();
    expect(screen.getByText('(8.3)')).toBeInTheDocument();
    expect(screen.getByText('SIMULATOR')).toBeInTheDocument();
    expect(screen.getByText('LIVE')).toBeInTheDocument();
  });

  it('renders LoginPage form inputs and submit button', () => {
    render(
      <AuthProvider>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByRole('heading', { name: /Welcome Back/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
  });
});

