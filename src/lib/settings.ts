/** Values that the browser tests replace, so that they can build a page with every section. */
import { profile } from '../data/profile';

const { SITE_CREDLY_URL, SITE_WEB3FORMS_KEY, SITE_TODAY } = process.env;

export const credlyUrl = SITE_CREDLY_URL ?? profile.credlyUrl;
export const web3formsKey = SITE_WEB3FORMS_KEY ?? profile.web3formsKey;
export const today = SITE_TODAY ? new Date(SITE_TODAY) : new Date();
