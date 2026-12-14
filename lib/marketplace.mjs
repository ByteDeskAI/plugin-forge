// One typed descriptor names the catalog. These aliases keep the existing JavaScript imports working.
import { MARKETPLACE } from './lifecycle/marketplace.mts';

export { MARKETPLACE };
export const DEFAULT_MARKETPLACE = MARKETPLACE.repository;
export const DEFAULT_MARKETPLACE_ALIAS = MARKETPLACE.name;
