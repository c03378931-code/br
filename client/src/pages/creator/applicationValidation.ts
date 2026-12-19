import { AUDIENCE_AGE_BUCKETS, CAMPAIGN_DURATIONS, CONTENT_CATEGORIES, PARTNERSHIP_INTERESTS, PLATFORMS, POSTING_FREQUENCIES, STREAM_FIRST_PLATFORMS } from '../../lib/countries';
import type { ApplicationData } from '../../lib/creatorTypes';

const PROFILE_HOSTS: Record<string, string[]> = {
  YOUTUBE: ['youtube.com', 'youtu.be'],
  TWITCH: ['twitch.tv'],
  KICK: ['kick.com'],
  TIKTOK: ['tiktok.com'],
  INSTAGRAM: ['instagram.com'],
  X: ['x.com', 'twitter.com'],
};

function nonNegativeNumber(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0;
}

function profileUrlError(platform: string, value: string): string | null {
  let url: URL;
  try { url = new URL(value); } catch { return 'Enter a full URL starting with https://'; }
  if (!['http:', 'https:'].includes(url.protocol)) return 'URL must use http or https.';
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const allowed = PROFILE_HOSTS[platform];
  if (allowed && !allowed.some((domain) => host === domain || host.endsWith(`.${domain}`))) return `URL should be a ${allowed[0]} link for this platform.`;
  if (url.pathname.replace(/\/+$/, '').length < 2) return 'URL should link to the public profile or channel page.';
  return null;
}

/** Client-side step gate mirrors the server's submission rules for quick feedback. */
export function validateApplicationStep(data: ApplicationData, step: number): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 1) {
    if (data.personal.legalName.trim().length < 2) errors['personal.legalName'] = 'Enter your full legal name.';
    if (!data.personal.preferredName.trim()) errors['personal.preferredName'] = 'Enter your preferred name.';
    if (!data.personal.ageConfirmed) errors['personal.ageConfirmed'] = 'Confirm you meet the minimum age requirement.';
    if (!['EMAIL', 'PHONE', 'OTHER'].includes(data.personal.contactMethod)) errors['personal.contactMethod'] = 'Select a preferred contact method.';
    if (!data.personal.timezone.trim()) errors['personal.timezone'] = 'Select your time zone.';
  }

  if (step === 2) {
    if (data.platforms.length === 0) errors.platforms = 'Add at least one content platform.';
    data.platforms.forEach((platform, index) => {
      const prefix = `platforms.${index}`;
      if (!(PLATFORMS as readonly {value:string;label:string}[]).some((item) => item.value === platform.platform)) errors[`${prefix}.platform`] = 'Select a platform.';
      const urlError = profileUrlError(platform.platform, platform.profileUrl);
      if (urlError) errors[`${prefix}.profileUrl`] = urlError;
      if (!platform.username.trim()) errors[`${prefix}.username`] = 'Enter the username or channel handle.';
      if (!nonNegativeNumber(platform.followers)) errors[`${prefix}.followers`] = 'Enter a valid follower or subscriber count.';
      if (STREAM_FIRST_PLATFORMS.includes(platform.platform)) {
        if (!nonNegativeNumber(platform.avgLiveViewers) && !nonNegativeNumber(platform.avgViews)) errors[`${prefix}.avgLiveViewers`] = 'Enter average live viewers or average video views.';
      } else if (!nonNegativeNumber(platform.avgViews)) {
        errors[`${prefix}.avgViews`] = 'Enter average views per post or video.';
      }
      if (platform.avgLiveViewers !== null && !nonNegativeNumber(platform.avgLiveViewers)) errors[`${prefix}.avgLiveViewers`] = 'Enter a valid number of live viewers.';
      if (!(POSTING_FREQUENCIES as readonly string[]).includes(platform.postingFrequency)) errors[`${prefix}.postingFrequency`] = 'Select how often you post.';
      if (!(CONTENT_CATEGORIES as readonly string[]).includes(platform.contentCategory)) errors[`${prefix}.contentCategory`] = 'Select your primary content category.';
    });
  }

  if (step === 3) {
    if (!data.audience.primaryCountries.length) errors['audience.primaryCountries'] = 'Select at least one primary audience country.';
    if (data.audience.primaryCountries.length > 5) errors['audience.primaryCountries'] = 'Select no more than five audience countries.';
    let ageTotal = 0;
    for (const bucket of AUDIENCE_AGE_BUCKETS) {
      const value = data.audience.ageDistribution[bucket];
      if (value === null || value === undefined) errors[`audience.ageDistribution.${bucket}`] = 'Enter a percentage from 0 to 100.';
      else {
        const number = Number(value);
        if (!Number.isFinite(number) || number < 0 || number > 100) errors[`audience.ageDistribution.${bucket}`] = 'Must be between 0 and 100.';
        else ageTotal += number;
      }
    }
    if (Object.keys(errors).some((key) => key.startsWith('audience.ageDistribution.')) || ageTotal !== 100) {
      errors['audience.ageDistribution'] = `Audience age percentages must add up to exactly 100% (currently ${ageTotal}%).`;
    }
    const engagement = Number(data.audience.engagementRate);
    if (data.audience.engagementRate === null || data.audience.engagementRate === undefined || !Number.isFinite(engagement) || engagement < 0 || engagement > 100) errors['audience.engagementRate'] = 'Enter an engagement rate from 0 to 100.';
    if (!data.audience.contentLanguages.length) errors['audience.contentLanguages'] = 'Add at least one content language.';
    if (!nonNegativeNumber(data.audience.monthlyReach)) errors['audience.monthlyReach'] = 'Enter an estimated monthly reach.';
  }

  if (step === 4) {
    if (!data.preferences.partnershipTypes.length) errors['preferences.partnershipTypes'] = 'Select at least one partnership type.';
    if (data.preferences.interestedInLivestreams === null) errors['preferences.interestedInLivestreams'] = 'Tell us whether livestream sponsorships interest you.';
    if (data.preferences.interestedInVideoIntegrations === null) errors['preferences.interestedInVideoIntegrations'] = 'Tell us whether video integrations interest you.';
    if (!(CAMPAIGN_DURATIONS as readonly string[]).includes(data.preferences.preferredDuration)) errors['preferences.preferredDuration'] = 'Select a preferred campaign duration.';
    if (data.preferences.workedWithSponsors === null) errors['preferences.workedWithSponsors'] = 'Tell us whether you have previously worked with sponsors.';
    if (data.preferences.workedWithSponsors && data.preferences.previousSponsors.trim().length < 3) errors['preferences.previousSponsors'] = 'Add at least one previous sponsor or describe your experience.';
    if (data.preferences.commercialExpectations.trim().length < 10) errors['preferences.commercialExpectations'] = 'Describe your commercial expectations (at least 10 characters).';
  }

  if (step === 5 && data.additional.motivation.trim().length < 40) errors['additional.motivation'] = 'Please write at least 40 characters about why you want to work with BackerBridge.';

  if (step === 6) {
    if (!data.consents.termsAccepted) errors['consents.termsAccepted'] = 'You must agree to the Terms of Service and Privacy Policy.';
    if (!data.consents.accuracyConfirmed) errors['consents.accuracyConfirmed'] = 'Confirm the information is accurate.';
    if (!data.consents.gamblingMarketingAck) errors['consents.gamblingMarketingAck'] = 'Acknowledge the eligibility and responsible-marketing requirements.';
    if (!data.consents.disclosureAck) errors['consents.disclosureAck'] = 'Agree to clearly disclose sponsored content.';
  }
  return errors;
}

export function validateWholeApplication(data: ApplicationData): Record<string, string> {
  return [1,2,3,4,5,6].reduce<Record<string,string>>((all, step) => ({...all, ...validateApplicationStep(data, step)}), {});
}
