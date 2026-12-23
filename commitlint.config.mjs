/** Conventional Commits drive release-please versioning — see docs/releasing.md. */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      ['extension', 'helper', 'ci', 'docs', 'deps', 'deps-dev', 'release', 'repo'],
    ],
  },
};
