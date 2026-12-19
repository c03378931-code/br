import { Navigate, Route, Routes } from 'react-router-dom';
import { AccountNotificationsPage } from './components/AccountNotifications';
import { CreatorLayout } from './components/CreatorLayout';
import { ProtectedRoute, PublicOnlyRoute } from './components/ProtectedRoute';
import { PublicLayout } from './components/PublicLayout';
import { StaffLayout } from './components/StaffLayout';
import AcceptInvite from './pages/auth/AcceptInvite';
import ForgotPassword from './pages/auth/ForgotPassword';
import Login from './pages/auth/Login';
import MfaSetup from './pages/auth/MfaSetup';
import Register from './pages/auth/Register';
import ResetPassword from './pages/auth/ResetPassword';
import VerifyEmail from './pages/auth/VerifyEmail';
import CreatorApplication from './pages/creator/Application';
import CreatorDashboard from './pages/creator/CreatorDashboard';
import CreatorSettings from './pages/creator/Settings';
import About from './pages/public/About';
import Contact from './pages/public/Contact';
import AppealSuspension from './pages/public/AppealSuspension';
import FAQ from './pages/public/FAQ';
import ForCreators from './pages/public/ForCreators';
import ForPartners from './pages/public/ForPartners';
import Home from './pages/public/Home';
import HowItWorks from './pages/public/HowItWorks';
import { CookiePolicy, EligibilityRequirements, PrivacyPolicy, ResponsibleMarketingPolicy, TermsOfService } from './pages/public/Legal';
import NotFound from './pages/public/NotFound';
import { CreatorMessages, CreatorOpportunities, CreatorPartnerships, PortalDataPage, StaffMessages, StaffOverview } from './pages/portal/PortalPages';
import CreatorPerformance from './pages/creator/Performance';
import { StaffApplicationDetail, StaffApplicationsList } from './pages/staff/Applications';
import { StaffPartnerDetail, StaffPartnersList } from './pages/staff/Partners';
import { StaffOpportunityDetail, StaffOpportunitiesList } from './pages/staff/Opportunities';
import { ContactInboxPage, JurisdictionSettingsPage, StaffTeamPage } from './pages/staff/Admin';
import StaffReviews from './pages/staff/Reviews';
import StaffAffiliateLinks from './pages/staff/AffiliateLinks';
import StaffAssignments from './pages/staff/Assignments';
import StaffUsers from './pages/staff/Users';
import DevOutbox from './pages/dev/DevOutbox';

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="how-it-works" element={<HowItWorks />} />
        <Route path="for-creators" element={<ForCreators />} />
        <Route path="for-partners" element={<ForPartners />} />
        <Route path="about" element={<About />} />
        <Route path="faq" element={<FAQ />} />
        <Route path="contact" element={<Contact />} />
        <Route path="appeal-suspension" element={<AppealSuspension />} />
        <Route path="privacy-policy" element={<PrivacyPolicy />} />
        <Route path="terms-of-service" element={<TermsOfService />} />
        <Route path="cookie-policy" element={<CookiePolicy />} />
        <Route path="responsible-marketing-policy" element={<ResponsibleMarketingPolicy />} />
        <Route path="eligibility-requirements" element={<EligibilityRequirements />} />
      </Route>

      <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
      <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/forgot-password" element={<PublicOnlyRoute><ForgotPassword /></PublicOnlyRoute>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/staff-invite" element={<AcceptInvite />} />
      <Route path="/staff/mfa-setup" element={<ProtectedRoute area="staff-mfa"><MfaSetup /></ProtectedRoute>} />
      <Route path="/dev/outbox" element={<DevOutbox />} />

      <Route path="/app" element={<ProtectedRoute area="creator"><CreatorLayout /></ProtectedRoute>}>
        <Route index element={<CreatorDashboard />} />
        <Route path="application" element={<CreatorApplication />} />
        <Route path="opportunities" element={<CreatorOpportunities />} />
        <Route path="opportunities/:id" element={<CreatorOpportunities />} />
        <Route path="partnerships" element={<CreatorPartnerships />} />
        <Route path="partnerships/:id" element={<CreatorPartnerships />} />
        <Route path="performance" element={<CreatorPerformance />} />
        <Route path="messages" element={<CreatorMessages />} />
        <Route path="messages/:threadId" element={<CreatorMessages />} />
        <Route path="notifications" element={<AccountNotificationsPage />} />
        <Route path="settings" element={<CreatorSettings />} />
        <Route path="mfa-setup" element={<ProtectedRoute area="creator"><MfaSetup /></ProtectedRoute>} />
      </Route>

      <Route path="/staff" element={<ProtectedRoute area="staff"><StaffLayout /></ProtectedRoute>}>
        <Route index element={<StaffOverview />} />
        <Route path="applications" element={<StaffApplicationsList />} />
        <Route path="assignments" element={<StaffAssignments />} />
        <Route path="applications/:id" element={<StaffApplicationDetail />} />
        <Route path="partners" element={<StaffPartnersList />} />
        <Route path="partners/:id" element={<StaffPartnerDetail />} />
        <Route path="opportunities" element={<StaffOpportunitiesList />} />
        <Route path="opportunities/:id" element={<StaffOpportunityDetail />} />
        <Route path="creators" element={<PortalDataPage title="Creators" endpoint="/api/staff/creators" kind="list" />} />
        <Route path="messages" element={<StaffMessages />} />
        <Route path="messages/:threadId" element={<StaffMessages />} />
        <Route path="notifications" element={<AccountNotificationsPage isStaff />} />
        <Route path="revenue" element={<PortalDataPage title="Revenue tracking" endpoint="/api/staff/revenue" kind="list" />} />
        <Route path="affiliate-links" element={<StaffAffiliateLinks />} />
        <Route path="audit-logs" element={<PortalDataPage title="Audit logs" endpoint="/api/staff/audit-logs" kind="list" />} />
        <Route path="reviews" element={<StaffReviews />} />
        <Route path="team" element={<StaffTeamPage />} />
        <Route path="users" element={<StaffUsers />} />
        <Route path="settings" element={<JurisdictionSettingsPage />} />
        <Route path="contact" element={<ContactInboxPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
