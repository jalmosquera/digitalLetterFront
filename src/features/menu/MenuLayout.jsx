import { Outlet, useLocation } from 'react-router-dom';
import Navbar from '@shared/components/menu/Navbar';
import Footer from '@shared/components/menu/Footer';
import { useLanguage } from '@shared/contexts/LanguageContext';
import usePublicCompany from './company/usePublicCompany';

const MenuLayout = () => {
  const { getTranslation, t } = useLanguage();
  const { pathname } = useLocation();
  const { company, isOrderingEnabled, error } = usePublicCompany(pathname);
  const companyName = getTranslation(company?.translations, 'name') || 'Equus Pub';

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-gray-900 transition-colors duration-200">
      {/* Navbar */}
      <Navbar companyName={companyName} isOrderingEnabled={isOrderingEnabled} />

      <main className="flex-grow">
        {error && (
          <p role="status" className="container-pepper py-3 text-center">
            {t('contact.companyUnavailable')}
          </p>
        )}
        <Outlet context={{ company, isOrderingEnabled }} />
      </main>

      {/* Footer */}
      <Footer company={company} />
    </div>
  );
};

export default MenuLayout;
