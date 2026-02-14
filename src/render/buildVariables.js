export function buildTemplateVariables({ projectContext, stackContext, packageVersion, providerContext }) {
  return {
    project: {
      name: projectContext.project.name,
      root: projectContext.project.root,
      stack: stackContext.detectedPacks.join(','),
    },
    runtime: {
      packageManager: projectContext.runtime.packageManager,
      os: projectContext.runtime.os,
      nodeVersion: projectContext.runtime.nodeVersion,
    },
    stack: {
      frontend: stackContext.flags.frontend,
      backendApi: stackContext.flags.backendApi,
      postgres: stackContext.flags.postgres,
    },
    providers: {
      claude: providerContext.providers.claude.supported,
      openai: providerContext.providers.openai.supported,
      gemini: providerContext.providers.gemini.supported,
      allSupported: providerContext.allSupported,
    },
    ukit: {
      version: packageVersion,
      installedAt: new Date().toISOString(),
    },
    user: {
      profile: 'default',
    },
  };
}
