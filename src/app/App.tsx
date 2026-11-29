import React, { useState } from 'react';
import { Header } from '../components/Header';
import { HomeScreen, type ScreenId } from '../components/HomeScreen';
import { PlaceholderScreen } from '../components/PlaceholderScreen';
import '../design-system/tokens.css';
import './App.css';

export const App: React.FC = () => {
  const [language, setLanguage] = useState<'hi' | 'en'>('en');
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('home');

  return (
    <div className="vachan-app">
      <Header
        language={language}
        onLanguageChange={(lang) => setLanguage(lang)}
      />

      {currentScreen === 'home' ? (
        <HomeScreen
          language={language}
          onNavigate={(screen) => setCurrentScreen(screen)}
        />
      ) : (
        <PlaceholderScreen
          screen={currentScreen}
          language={language}
          onBack={() => setCurrentScreen('home')}
        />
      )}
    </div>
  );
};

export default App;
