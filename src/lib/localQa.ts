// Only an explicitly enabled development build may use the isolated local project.
export const isLocalQa = import.meta.env.DEV && import.meta.env.VITE_CITYEVE_LOCAL_QA === 'true';
export const localQaProjectId = 'demo-cityeve-ad-reports';
if (isLocalQa && typeof window !== 'undefined' && !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
  throw new Error('LOCAL_QA_REQUIRES_LOOPBACK_HOST');
}
