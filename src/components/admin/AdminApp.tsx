import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext.tsx';
import { AdminGuard } from './AdminGuard.tsx';
import { AdminLayout } from './AdminLayout.tsx';
import { AdminDashboardPage } from './AdminDashboardPage.tsx';
import { AdminArticlesPage } from './AdminArticlesPage.tsx';
import { AdminArticleEditorPage } from './AdminArticleEditorPage.tsx';
import { AdminTaxonomyPage } from './AdminTaxonomyPage.tsx';
import { AdminContentIntelligencePage } from './AdminContentIntelligencePage.tsx';
import { AdminKeywordResearchPage } from './AdminKeywordResearchPage.tsx';
import { AdminContentAutopilotPage } from './AdminContentAutopilotPage.tsx';
import { AdminIndexingPage } from './AdminIndexingPage.tsx';
import { AdminSearchPerformancePage } from './AdminSearchPerformancePage.tsx';
import { AdminAiSearchVisibilityPage } from './AdminAiSearchVisibilityPage.tsx';
import { AdminContentUpdatesPage } from './AdminContentUpdatesPage.tsx';
import { AdminEditorialCalendarPage } from './AdminEditorialCalendarPage.tsx';
import { AdminInternalLinksPage } from './AdminInternalLinksPage.tsx';
import { AdminIntegrationsPage } from './AdminIntegrationsPage.tsx';
import { AdminSettingsPage } from './AdminSettingsPage.tsx';
import { AdminActivityPage } from './AdminActivityPage.tsx';

export const AdminApp: React.FC = () => (
  <AuthProvider>
    <AdminGuard>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="articles" element={<AdminArticlesPage />} />
          <Route path="articles/new" element={<AdminArticleEditorPage />} />
          <Route path="articles/:id" element={<AdminArticleEditorPage />} />
          <Route path="categories" element={<AdminTaxonomyPage mode="categories" />} />
          <Route path="tags" element={<AdminTaxonomyPage mode="tags" />} />
          <Route path="authors" element={<AdminTaxonomyPage mode="authors" />} />
          <Route path="content-intelligence" element={<AdminContentIntelligencePage />} />
          <Route path="keyword-research" element={<AdminKeywordResearchPage />} />
          <Route path="content-autopilot" element={<AdminContentAutopilotPage />} />
          <Route path="indexing" element={<AdminIndexingPage />} />
          <Route path="search-performance" element={<AdminSearchPerformancePage />} />
          <Route path="ai-search-visibility" element={<AdminAiSearchVisibilityPage />} />
          <Route path="content-updates" element={<AdminContentUpdatesPage />} />
          <Route path="editorial-calendar" element={<AdminEditorialCalendarPage />} />
          <Route path="internal-links" element={<AdminInternalLinksPage />} />
          <Route path="integrations" element={<AdminIntegrationsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="activity" element={<AdminActivityPage />} />
          <Route path="*" element={<Navigate to="dashboard" replace />} />
        </Route>
      </Routes>
    </AdminGuard>
  </AuthProvider>
);

export default AdminApp;
