import nx from "@nx/eslint-plugin";

export default [
    ...nx.configs["flat/base"],
    ...nx.configs["flat/typescript"],
    ...nx.configs["flat/javascript"],
    {
        ignores: [
            "**/dist",
            "**/out-tsc"
        ]
    },
    {
        files: [
            "**/*.ts",
            "**/*.tsx",
            "**/*.js",
            "**/*.jsx"
        ],
        rules: {
            "@nx/enforce-module-boundaries": [
                "error",
                {
                    enforceBuildableLibDependency: true,
                    allow: [
                        "^.*/eslint(\\.base)?\\.config\\.[cm]?[jt]s$"
                    ],
                    depConstraints: [
                        {
                            // Apps import the product UI, data-access, shared types and utils.
                            // They cannot import the raw Spartan Helm layer (type:ui wraps it).
                            sourceTag: 'type:app',
                            onlyDependOnLibsWithTags: [
                                'type:ui',
                                'type:data-access',
                                'type:shared',
                                'type:util',
                            ],
                        },
                        {
                            // The wrapper layer is the only place allowed to consume Helm.
                            sourceTag: 'type:ui',
                            onlyDependOnLibsWithTags: [
                                'type:spartan',
                                'type:util',
                                'type:shared',
                            ],
                        },
                        {
                            // Helm owns itself: no dependency on apps, wrappers or features.
                            sourceTag: 'type:spartan',
                            onlyDependOnLibsWithTags: ['type:util', 'type:shared'],
                        },
                        {
                            // Data-access is framework-agnostic HTTP + shared types only.
                            sourceTag: 'type:data-access',
                            onlyDependOnLibsWithTags: ['type:shared', 'type:util'],
                        },
                        {
                            // Feature libraries may use UI, data-access, shared types and utils.
                            sourceTag: 'type:feature',
                            onlyDependOnLibsWithTags: [
                                'type:ui',
                                'type:data-access',
                                'type:shared',
                                'type:util',
                            ],
                        },
                        {
                            sourceTag: '*',
                            onlyDependOnLibsWithTags: ['*'],
                        },
                    ]
                }
            ]
        }
    },
    {
        files: [
            "**/*.ts",
            "**/*.tsx",
            "**/*.cts",
            "**/*.mts",
            "**/*.js",
            "**/*.jsx",
            "**/*.cjs",
            "**/*.mjs"
        ],
        // Override or add rules here
        rules: {}
    }
];
