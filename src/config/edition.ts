export type AppEdition = 'personal' | 'public';

export const APP_EDITION: AppEdition =
  import.meta.env.VITE_APP_EDITION === 'public' ? 'public' : 'personal';

export const IS_PUBLIC_EDITION = APP_EDITION === 'public';
export const IS_PERSONAL_EDITION = APP_EDITION === 'personal';
