import React, { useEffect, useState, useRef } from 'react';
import { NavLink, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import Hero from '../components/Hero.jsx';
import OverviewTab from './tabs/OverviewTab.jsx';
import ProductIntelligenceTab from './tabs/ProductIntelligenceTab.jsx';
import CustomersTab from './tabs/CustomersTab.jsx';
import TimeLocationTab from './tabs/TimeLocationTab.jsx';
import RecommendationsTab from './tabs/RecommendationsTab.jsx';
import CategoriesTab from './tabs/CategoriesTab.jsx';
import BehaviorTab from './tabs/BehaviorTab.jsx';
import ClusterTab from './tabs/ClusterTab.jsx';
import PipelineTab from './tabs/PipelineTab.jsx';
import { fetchSummary } from '../services/api.js';

const ALL_TABS = [
  { id: 'tab-link-overview', path: '/home/overview', label: 'Overview', ariaControls: 'tab-overview' },
  { id: 'tab-link-pi', path: '/home/product-intelligence', label: 'Product Intelligence', ariaControls: 'tab-product-intelligence' },
  { id: 'tab-link-customers', path: '/home/customers', label: 'Customers', ariaControls: 'tab-customers' },
  { id: 'tab-link-timeloc', path: '/home/time-location', label: 'Time & Location', ariaControls: 'tab-time-location' },
  { id: 'tab-link-recs', path: '/home/recommendations', label: 'Recommendations', ariaControls: 'tab-recommendations' },
  { id: 'tab-link-categories', path: '/home/categories', label: 'Categories', ariaControls: 'tab-categories' },
  { id: 'tab-link-cluster', path: '/home/cluster', label: 'Cluster', ariaControls: 'tab-cluster', adminOnly: true },
  { id: 'tab-link-pipeline', path: '/home/pipeline', label: 'Pipeline & History', ariaControls: 'tab-how-it-works', adminOnly: true }
];

export default function Home() {
  const [summary, setSummary] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const navTabsRef = useRef(null);

  const username = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('clickstream_user')) || 'analyst';
  const role = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('clickstream_role')) || 'analyst';
  const isAdmin = role === 'admin';
  const TABS = ALL_TABS.filter((t) => !t.adminOnly || isAdmin);

  useEffect(() => {
    fetchSummary()
      .then(setSummary)
      .catch((err) => console.warn('Could not fetch hero summary:', err.message));
  }, []);

  const handleSignOut = () => {
    sessionStorage.removeItem('clickstream_token');
    sessionStorage.removeItem('clickstream_user');
    sessionStorage.removeItem('clickstream_role');
    navigate('/login', { replace: true });
  };

  const handleKeyDown = (e, index) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      navigate(TABS[(index + 1) % TABS.length].path);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      navigate(TABS[(index - 1 + TABS.length) % TABS.length].path);
    } else if (e.key === 'Home') {
      e.preventDefault();
      navigate(TABS[0].path);
    } else if (e.key === 'End') {
      e.preventDefault();
      navigate(TABS[TABS.length - 1].path);
    }
  };

  return (
    <div className="home-container">
      <header className="home-header">
        <div className="home-header-left">
          <span className="logo">Clickstream</span>
          <span className="header-badge">Hadoop MapReduce</span>
        </div>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
        >
          <span className="hamburger-line" />
          <span className="hamburger-line" />
          <span className="hamburger-line" />
        </button>

        <div className={`home-header-right ${mobileMenuOpen ? 'mobile-open' : ''}`}>
          <nav
            ref={navTabsRef}
            className="home-nav-tabs"
            role="tablist"
            aria-label="Analytics Sections"
          >
            {TABS.map((tab, idx) => {
              const isActive = location.pathname === tab.path || (tab.path === '/home/overview' && location.pathname === '/home');
              return (
                <NavLink
                  key={tab.path}
                  id={tab.id}
                  to={tab.path}
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={tab.ariaControls}
                  tabIndex={isActive ? 0 : -1}
                  className={({ isActive: linkActive }) =>
                    `nav-tab ${linkActive || (tab.path === '/home/overview' && location.pathname === '/home') ? 'active' : ''}`
                  }
                  onClick={() => setMobileMenuOpen(false)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                >
                  {tab.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="user-profile">
            <span className="user-name">{username}</span>
            <span className="header-badge" title="IAM Role">{role === 'admin' ? 'admin · Cloud Architect' : 'analyst · Business User'}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="signout-btn"
              aria-label="Sign out of account"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <Hero
        views={summary?.views || 0}
        carts={summary?.cartAdds || 0}
        purchases={summary?.purchases || 0}
        conversion={summary?.conversionRate || 0}
        abandonment={summary?.cartAbandonmentRate || 0}
        peakHour={summary?.peakHour ?? 15}
      />

      <main className="home-main tab-view-area">
        <Routes>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<OverviewTab />} />
          <Route path="product-intelligence" element={<ProductIntelligenceTab />} />
          <Route path="customers" element={<CustomersTab />} />
          <Route path="time-location" element={<TimeLocationTab />} />
          <Route path="recommendations" element={<RecommendationsTab />} />
          <Route path="categories" element={<CategoriesTab />} />
          <Route path="behavior" element={<BehaviorTab />} />
          <Route path="products" element={<Navigate to="../product-intelligence" replace />} />
          <Route path="cluster" element={isAdmin ? <ClusterTab /> : <Navigate to="../overview" replace />} />
          <Route path="pipeline" element={isAdmin ? <PipelineTab /> : <Navigate to="../overview" replace />} />

          <Route path="funnel" element={<Navigate to="overview" replace />} />
          <Route path="traffic" element={<Navigate to="overview" replace />} />
          <Route path="how-it-works" element={<Navigate to={isAdmin ? 'pipeline' : 'overview'} replace />} />
          <Route path="*" element={<Navigate to="overview" replace />} />
        </Routes>
      </main>
    </div>
  );
}
