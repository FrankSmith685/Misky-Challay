import type { BusinessInfo } from '@services/businessInfo';
import {
  settingsAdminApi,
  type BusinessSettingsState,
  type CommunicationSettingsInput,
  type CommunicationSettingsState,
  type LocalPaymentSettings,
  type LocalPaymentSettingsState,
  type ReceiptSettingsState,
} from '../services/settingsAdmin.service';
import { useSettingsEditor } from './useSettingsEditor';

export const BUSINESS_SOCIAL_OPTIONS = [
  { platform: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/tu-cuenta' },
  { platform: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/tu-pagina' },
  { platform: 'tiktok', label: 'TikTok', placeholder: 'https://tiktok.com/@tu-cuenta' },
  { platform: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@tu-cuenta' },
] as const;

const toProfileForm = ({ business }: BusinessSettingsState): BusinessInfo => ({
  ...business,
  socialLinks: BUSINESS_SOCIAL_OPTIONS.map(
    ({ platform }) =>
      business.socialLinks?.find((link) => link.platform === platform) ?? {
        platform,
        url: '',
        enabled: false,
      },
  ),
});

const toPaymentForm = ({ localPayments }: LocalPaymentSettingsState): LocalPaymentSettings => ({
  ...localPayments,
  paymentWindowMinutes: localPayments.paymentWindowMinutes ?? 15,
  reviewAlertMinutes: localPayments.reviewAlertMinutes ?? 10,
});

const toCommunicationForm = ({
  communication,
}: CommunicationSettingsState): CommunicationSettingsInput => ({
  emailNotificationsEnabled: communication.emailNotificationsEnabled,
  inAppNotificationsEnabled: communication.inAppNotificationsEnabled,
  orderUpdatesEnabled: communication.orderUpdatesEnabled,
  whatsappUpdatesEnabled: communication.whatsappUpdatesEnabled,
  planUpdatesEnabled: communication.planUpdatesEnabled,
  staffAccessEnabled: communication.staffAccessEnabled,
  availabilityAlertsEnabled: communication.availabilityAlertsEnabled,
  availabilityEmailSubject: communication.availabilityEmailSubject,
  availabilityEmailBody: communication.availabilityEmailBody,
  smtpHost: communication.smtpHost,
  smtpPort: communication.smtpPort,
  smtpSecure: communication.smtpSecure,
  smtpUser: communication.smtpUser,
  smtpPassword: '',
  clearSmtpPassword: false,
  fromEmail: communication.fromEmail,
  fromName: communication.fromName,
  replyToEmail: communication.replyToEmail,
});

const toReceiptForm = ({ receipts }: ReceiptSettingsState) => receipts;

export const useBusinessProfile = () =>
  useSettingsEditor(settingsAdminApi.getBusiness, toProfileForm, settingsAdminApi.updateBusiness);
export const useBusinessPayments = () =>
  useSettingsEditor(
    settingsAdminApi.getLocalPayments,
    toPaymentForm,
    settingsAdminApi.updateLocalPayments,
  );
export const useBusinessCommunication = () =>
  useSettingsEditor(
    settingsAdminApi.getCommunication,
    toCommunicationForm,
    settingsAdminApi.updateCommunication,
  );
export const useBusinessReceipts = (enabled: boolean) =>
  useSettingsEditor(
    settingsAdminApi.getReceipts,
    toReceiptForm,
    settingsAdminApi.updateReceipts,
    enabled,
  );
