import React, { useState } from 'react';
import { Header } from '../components/Header';
import { HomeScreen, type ScreenId } from '../components/HomeScreen';
import { PlaceholderScreen } from '../components/PlaceholderScreen';
import { AgreementFlow } from '../components/agreement/AgreementFlow';
import { VerifyScreen } from '../components/VerifyScreen';
import type { ExportPackage } from '../engines/trust/schema';
import '../design-system/tokens.css';
import './App.css';

export const App: React.FC = () => {
  const [language, setLanguage] = useState<'hi' | 'en'>('en');
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('home');
  const [verifyInitialPkg, setVerifyInitialPkg] = useState<ExportPackage | null>(null);

  const handleNavigate = (screen: ScreenId) => {
    setVerifyInitialPkg(null);
    setCurrentScreen(screen);
  };

  const handleVerifyFromSealed = (pkg: ExportPackage) => {
    setVerifyInitialPkg(pkg);
    setCurrentScreen('verify');
  };

  return (
    <div className="vachan-app">
      <Header
        language={language}
        onLanguageChange={(lang) => setLanguage(lang)}
      />

      {currentScreen === 'home' && (
        <HomeScreen
          language={language}
          onNavigate={handleNavigate}
        />
      )}

      {currentScreen === 'create' && (
        <AgreementFlow
          language={language}
          onExitToHome={() => handleNavigate('home')}
          onVerifyPackage={handleVerifyFromSealed}
        />
      )}

      {currentScreen === 'verify' && (
        <VerifyScreen
          language={language}
          initialPackage={verifyInitialPkg}
          onBack={() => handleNavigate('home')}
        />
      )}

      {currentScreen === 'demo' && (
        <PlaceholderScreen
          screen="demo"
          language={language}
          onBack={() => handleNavigate('home')}
        />
      )}
    </div>
  );
};

export default App;
