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
      // original flags
      frontend: stackContext.flags.frontend,
      backendApi: stackContext.flags.backendApi,
      postgres: stackContext.flags.postgres,
      // new context flags
      typescript: stackContext.flags.typescript ?? false,
      testing: stackContext.flags.testing ?? false,
      nuxt: stackContext.flags.nuxt ?? false,
      next: stackContext.flags.next ?? false,
      flutter: stackContext.flags.flutter ?? false,
      reactNative: stackContext.flags.reactNative ?? false,
      docker: stackContext.flags.docker ?? false,
      monorepo: stackContext.flags.monorepo ?? false,
      git: stackContext.flags.git ?? false,
    },
    providers: {
      unic: providerContext.providers?.unic?.supported ?? false,
    },
    ukit: {
      version: packageVersion,
    },
    user: {
      profile: 'default',
    },
  };
}
