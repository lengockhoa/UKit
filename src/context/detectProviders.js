export async function detectProviders() {
  const providers = {
    unic: {
      supported: true,
    },
  };

  return {
    providers,
    allSupported: true,
  };
}
