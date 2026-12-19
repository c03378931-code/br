/** Creator-facing API types (mirrors server/src/services/creatorView.ts and routes/creator.ts). */

export interface CreatorContract {
  id: string;
  title: string;
  status: string;
  statusLabel: string;
  valueCents: number;
  currency: string;
  paymentTerms: string | null;
  disclosureTerms: string | null;
  effectiveDate: string | null;
  endDate: string | null;
  creatorSignedAt: string | null;
  creatorSignedName: string | null;
  executedAt: string | null;
  needsSignature: boolean;
}

export interface CreatorDeliverable {
  id: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  status: string;
  submissionNote: string | null;
  submissionUrl: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  canSubmit: boolean;
}

export interface CreatorCampaign {
  id: string;
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  reportingRequirements: string | null;
  startedAt: string | null;
  completedAt: string | null;
  deliverables: CreatorDeliverable[];
}

export interface CreatorOpportunity {
  id: string;
  reference: string;
  partnerName: string;
  campaignType: string;
  campaignTypeLabel: string;
  proposedCompensationCents: number;
  currency: string;
  deliverables: string;
  campaignDuration: string;
  stage: string;
  stageLabel: string;
  creatorDecision: string;
  creatorDecisionAt: string | null;
  creatorResponseNote: string | null;
  sharedWithCreatorAt: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  canRespond: boolean;
  contract: CreatorContract | null;
  campaign: CreatorCampaign | null;
  campaignStatus: string | null;
  partnerWebsite?: string | null;
}

export interface ApplicationData {
  personal: {
    legalName: string;
    preferredName: string;
    email: string;
    country: string;
    timezone: string;
    ageConfirmed: boolean;
    contactMethod: string;
  };
  platforms: PlatformEntry[];
  audience: {
    primaryCountries: string[];
    ageDistribution: Record<string, number | null>;
    engagementRate: number | string | null;
    contentLanguages: string[];
    monthlyReach: number | string | null;
    notes: string;
  };
  preferences: {
    partnershipTypes: string[];
    interestedInLivestreams: boolean | null;
    interestedInVideoIntegrations: boolean | null;
    preferredDuration: string;
    workedWithSponsors: boolean | null;
    previousSponsors: string;
    commercialExpectations: string;
    excludedCategories: string;
  };
  additional: {
    motivation: string;
  };
  consents: {
    termsAccepted: boolean;
    accuracyConfirmed: boolean;
    gamblingMarketingAck: boolean;
    disclosureAck: boolean;
  };
}

export interface PlatformEntry {
  platform: string;
  profileUrl: string;
  username: string;
  followers: number | string | null;
  avgViews: number | string | null;
  avgLiveViewers: number | string | null;
  postingFrequency: string;
  contentCategory: string;
}

export interface CreatorApplicationResponse {
  user: { id: string; email: string; fullName: string; emailVerifiedAt: string | null; mfaEnabled: boolean };
  profile: { preferredName: string | null; country: string; timezone: string; contactMethod: string; dateOfBirth?: string };
  application: {
    id: string;
    reference: string;
    status: string;
    statusLabel: string;
    statusNote: string | null;
    revision: number;
    currentStep: number;
    submittedAt: string | null;
    lastSubmittedAt: string | null;
    updatedAt: string;
    editable: boolean;
  } | null;
  data: ApplicationData;
  editable: boolean;
  timeline: Array<{ id: string; toStatus: string; statusLabel: string; note: string | null; createdAt: string }>;
  documents: Array<{
    id: string;
    category: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
    section?: string | null;
  }>;
}
