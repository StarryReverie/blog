{
  description = "Blog";

  inputs.flake-parts = {
    url = "github:hercules-ci/flake-parts/main";
    inputs.nixpkgs-lib = {
      follows = "nixpkgs";
    };
  };

  inputs.nixpkgs = {
    url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";
  };

  inputs.systems = {
    url = "github:nix-systems/default/main";
  };

  outputs =
    { flake-parts, ... }@inputs:
    flake-parts.lib.mkFlake { inherit inputs; } {
      systems = import inputs.systems;

      imports = [
        inputs.flake-parts.flakeModules.partitions
        ./nix/flake
      ];

      partitions = {
        dev = {
          module = ./nix/flake/dev;
          extraInputsFlake = ./nix/flake/dev;
        };
      };

      partitionedAttrs = {
        checks = "dev";
        devShells = "dev";
        formatter = "dev";
        inputsDev = "dev";
      };
    };
}
