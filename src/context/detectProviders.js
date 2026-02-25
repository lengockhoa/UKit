export async function detectProviders(_projectRoot) {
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
