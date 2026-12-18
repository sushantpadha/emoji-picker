// Lint config for GJS / GNOME Shell code. Run: npx eslint .
export default [
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                global: 'readonly', log: 'readonly', logError: 'readonly',
                print: 'readonly', printerr: 'readonly', imports: 'readonly',
                ARGV: 'readonly', console: 'readonly',
                TextDecoder: 'readonly', TextEncoder: 'readonly',
            },
        },
        rules: {
            'no-undef': 'error',
            'no-unused-vars': ['error', {argsIgnorePattern: '^_'}],
            'no-redeclare': 'error',
            'no-unreachable': 'error',
            'no-dupe-keys': 'error',
            'no-duplicate-case': 'error',
            'no-fallthrough': 'error',
            'no-self-assign': 'error',
            'eqeqeq': ['error', 'smart'],
            'prefer-const': 'error',
            'no-var': 'error',
        },
    },
];
