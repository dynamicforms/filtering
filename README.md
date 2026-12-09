# DynamicForms Filtering

Filter records for Python and TypeScript: a platform-agnostic JSON format for filters, a parser that turns text such as
`walk:<30min transfers:<=1` into a filter, human-readable descriptions of filters, and executors that apply a filter
in memory or translate it for a backend (Django ORM, adorm, fastapi-viewsets).

The Python package [`dynamicforms-filtering`](https://pypi.org/project/dynamicforms-filtering/) and the npm package
[`@dynamicforms/filtering`](https://www.npmjs.com/package/@dynamicforms/filtering) share one version number.

## Installation

```sh
pip install dynamicforms-filtering
npm install @dynamicforms/filtering
```

The core has no runtime dependencies. The Python executors and descriptions that need another library are optional
extras:

| Extra | Adds |
| --- | --- |
| `adorm` | filters as adorm `Q` objects |
| `django` | filters as Django ORM `Q` objects |
| `fastapi-viewsets` | filters as a fastapi-viewsets filter model |
| `i18n` | translated descriptions through vue-i18n-python |

```sh
pip install "dynamicforms-filtering[django,i18n]"
```

The TypeScript executors are separate entry points of the npm package, e.g. `@dynamicforms/filtering/memory`.

## Example

To come.

## Documentation

[docs.velis.si/dynamicforms/filtering](https://docs.velis.si/dynamicforms/filtering/)

## License

[MIT](https://github.com/dynamicforms/filtering/blob/main/LICENSE)
