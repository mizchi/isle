// The TSRX projection isle's markup is type-checked through (tsconfig: "tsrx": { "compiler": "isle/tsrx" }): TSRX
// projected to TSX whose helpers come from isle/tsrx-types, so a check needs neither React nor its types. It only
// types; isle's compiler (./compiler) is what builds.
import { analyzeTsrx, createJsxTransform, createVolarMappingsResult, dedupeMappings, hasPlatformNamespace, parseModule, specializePlatform, withPlatformTypes } from '@tsrx/core';

const TYPES = 'isle/tsrx-types';

const transform = createJsxTransform({
  name: 'isle',
  imports: {
    fragment: TYPES,
    suspense: TYPES,
    dynamic: TYPES,
    dynamicFactory: {},
    errorBoundary: TYPES,
    tryBody: TYPES,
    mergeRefs: TYPES,
    refProp: TYPES,
    forOfIterableHelper: TYPES,
  },
  directRuntimeImports: {
    errorBoundary: TYPES,
    tryBody: TYPES,
    mergeRefs: TYPES,
    refProp: TYPES,
    forOfIterableHelper: TYPES,
  },
  jsx: {
    rewriteClassAttr: false,
    classAttrName: 'class',
    hostSpreadClassProps: ['class'],
    classValue: 'text',
    multiRefStrategy: 'merge-refs',
    shareMergedRefs: true,
    hostSpreadRefBinding: 'in-place',
    pendingFallback: 'try-body',
  },
  validation: { requireUseServerForAwait: false },
});

/**
 * TSRX source to TSX plus the mappings back to it, for `@tsrx/typescript-plugin` and `@tsrx/content-mapper`.
 * @param {string} source
 * @param {string} filename
 * @param {{ loose?: boolean, platform?: 'web' | 'ios' | 'android' }} [options]
 */
export function compile_to_volar_mappings(source, filename, options) {
  const errors = [], comments = [];
  let ast = parseModule(source, filename, { ...options, collect: true, loose: !!options?.loose, preserveParens: true, keywordTokens: true, errors, comments });
  const platformFlags = hasPlatformNamespace(ast);
  ast = specializePlatform(ast, options?.platform, filename, { errors, comments });
  analyzeTsrx(ast, filename, { collect: true, loose: !!options?.loose, typeOnly: true, errors, comments });
  const transformed = transform(ast, source, filename, { ...options, collect: true, loose: !!options?.loose, typeOnly: true, errors, comments });
  const result = createVolarMappingsResult({ ast: transformed.ast, ast_from_source: ast, source, generated_code: transformed.code, source_map: transformed.map, errors });
  const deduped = { ...result, mappings: dedupeMappings(result.mappings) };
  return platformFlags ? withPlatformTypes(deduped, options?.platform, transformed.ast) : deduped;
}
