# [2.1.0](https://github.com/nucleuseru/y-convex/compare/v2.0.0...v2.1.0) (2026-12-29)


### Bug Fixes

* harden sync engine, provider, awareness, and replace test suite ([5b01cc6](https://github.com/nucleuseru/y-convex/commit/5b01cc678dea92c813abe1251fdd094e658bc3c5))


### Features

* improve Yjs ecosystem compatibility and add checkAwarenessWrite guard ([c9fbd86](https://github.com/nucleuseru/y-convex/commit/c9fbd86263f5d515f154e923508bca9b377b8576))

# [2.0.0](https://github.com/nucleuseru/y-convex/compare/v1.0.1...v2.0.0) (2026-12-29)


* feat!: implement v2 Yjs sync engine, provider, and example app ([3d491ba](https://github.com/nucleuseru/y-convex/commit/3d491ba21dfadebd9795753e11b8eae2c68b6fd2))


### Features

* add sync state visibility, large pushes, lifecycle hooks, and React bindings ([a02fe04](https://github.com/nucleuseru/y-convex/commit/a02fe043224c5a33354919090362348e25843eca))


### BREAKING CHANGES

* Removes all v1 schema columns, function APIs, and the
useYConvexSync hook. Consumers must migrate to the v2 schema, exposeApi
endpoints, and useYConvexProvider / useYConvexAwareness hooks.

# 1.0.1 (2026-03-11)

### Features

- Add comprehensive documentation for the y-convex component and update package
  keywords.
  ([3ef4e7d](https://github.com/nucleus48/y-convex/commit/3ef4e7dde6c5f65728d639c77d836042361de620))
- Implement Yjs synchronization with Convex, including new React hook, backend
  functions, and schema updates, while removing old examples and tests.
  ([21453f1](https://github.com/nucleus48/y-convex/commit/21453f1460e941ae0079d2c42e966096622203da))
- Rename package from `@nucleus48/y-convex` to `y-convex` and update the package
  description.
  ([052341b](https://github.com/nucleus48/y-convex/commit/052341bb50ff5def00e343d22fd1458a1c0fff77))

## 0.1.1

- Initial release.
