# enefes

`enefes` is a TypeScript NFS client for modern JavaScript runtimes.

The project currently targets NFSv3, with possible NFSv4 support later.

## Status

Early development. The public API is not stable yet.

## Installation

```sh
npm install enefes
```

## Usage

The high-level NFS client API is still under development.

Low-level protocol components may also be exposed for direct access to XDR and RPC primitives.

## Runtime support

`enefes` aims to keep its core portable across modern JavaScript runtimes by preferring standard JavaScript and Web APIs where practical.

Runtime support will be documented as the implementation matures.

## Development

Install dependencies:

```sh
npm install
```

Run tests:

```sh
npm test
```

## License

Apache-2.0
