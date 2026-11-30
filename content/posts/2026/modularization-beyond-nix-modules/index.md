---
title: 超越 Nix 模块系统的模块化
date: 2026-11-28T22:31:24+08:00
draft: false
categories:
  - Showcase
  - Thought
tags:
  - Algebra
  - Haskell
  - Linux
  - Nix
  - NixOS
  - Project
math: false
---

Nix 模块系统自然用的是模块作为基本单元，然而它真的模块化吗？配置 NixOS 需要一个比 Nix 模块系统更好的模块化方法。

<!--more-->

## 背景

回想起来，我开始尝试 Nix 和 NixOS 已经三年了，也写了许多的 NixOS 配置。但是这些配置总是不能让我满意，在规模达到一定程度后就开始难以管理了。我一次又一次重构配置，试图找到一个可扩展和可维护的配置设计模式。

在[之前的一篇文章](/journals/2026/10/26/10-27/)里，我提到过想要再次重构 NixOS 的配置了，而这一次我有了不同的想法。最近一周我终于有时间开始完善这个思路，最终编写了一个新的 Nix 模块系统之上的 eDSL，叫作 [ef](https://github.com/StarryReverie/ef-edsl)。

所以在本文里，我想要总结现有方法的缺陷，并介绍我自己的方法背后的思想和选择。

## 解读 Nix 模块系统

Nix 模块系统即 Nix Module System 是 Nixpkgs Lib 的一部分，提供了一套声明数据模式、定义配置和合并最终配置的 eDSL。Nix 模块系统是 NixOS 和 Home Manager 等 NixOS 生态圈工具的基础，所有的这些工具的配置都是在 Nix 模块系统之上编写的。

可是我也认为 Nix 模块系统也暴露了一些 Nix 和 NixOS 生态的不足，Nix 模块系统并不是一个好的 DSL。

### Nix 模块系统究竟差在了哪里

首先来看看这个模块系统到底指的是什么。Nix 语言有模块吗？实际上是没有的。Nix 语言只有一个个 Nix 文件，每个 Nix 文件都定义了一个 Nix 表达式。因此，想要跨文件引用 Nix 表达式，就需要通过 `import` 内置函数从另外一个 Nix 文件中导入。Nix 中没有 top-level 的概念，没有模块树的概念，更没有项目的概念。所以在 Nix 中想要编写一个函数库是多么麻烦，函数难以跨文件引用其他函数，函数的命名空间难以组织，一切都只能用 attrset 模拟。所谓的“Nix 模块系统”，本来应代表 Nix 语言中的符号的组织机制，却被用来命名一个语言之外的 DSL。我不喜欢称呼这些 NixOS 或 Home Manager 的配置片段为模块，但是木已成舟，这种称呼没有办法再改了。

再看看 Nix 模块系统是如何工作的。Nix 模块系统使用 `lib.evalModules` 收集了一系列的配置片段，每一个配置片段都是函数、或可以转换为一个函数。`lib.evalModules` 将这些片段合并为一个大函数，并使用不动点的方式求得最终的结果，通俗来说就是把配置的结果也被作为配置的参数传入进去求值，构成了一个递归、交叉的过程。

这有什么坏处呢？不动点求值的方式难以理解，特别是对那些较少接触函数式编程的新用户。在编写一个配置片段时，如果要引用其他的配置的值，需要通过 `{ config, ... }: { ... }` 中的 `config` 参数来获得，这个 `config` 就是最终的配置的值。然而对于大多数人来说，感受可能就是 ？？？了，什么叫做配置的结果是配置的参数？Nix 生态中对不动点的应用已经到达了~~出神入化、登峰造极的水平~~，同样作为 lazy eval 语言的 Haskell 也不敢这么滥用。

同时，这种方式也显著增加了写出无限递归代码的可能性，比如交叉引用，比如再配合上 `lib.mkIf` 和 `lib.types.submodule` 这些东西，如果没有对模块系统的模型的较深刻理解，那么离 `infinite recursion encountered` 就不远了。如果求值模型本身就不是递归的，那么又如何能够无限递归呢？

还有，模块内的依赖关系和数据流关系很复杂。任意一个配置定义都可以引用整个配置中的任意一个角落的值，配置片段之间则没有任何的隔离，毕竟所有配置片段也是要被合并到一起的。每一个配置片段难以分析自己到底依赖了那些配置片段、被哪些配置片段依赖。更加复杂的是，为了支持更灵活的选择性启用配置（`lib.mkIf`）、优先级控制（`lib.mkDefault`、`lib.mkForce` 等）、顺序控制（`lib.mkBefore`、`lib.mkAfter`）等等功能，想要分析一个配置项最终是否会被使用、如何被使用实在是太复杂了。最终，整个配置就变成了 spaghetti。

### Nix 模块系统的优点

当然也不能把 Nix 模块系统说的一无是处。

Nix 模块系统提供了选项定义，相当于对于配置可以接受的数据类型进行了约束。Nix 语言本身的数据类型比较单一，Nix 模块系统的选项类型则更加丰富，算是对 Nix 语言本身的补充。定义了选项后，编写配置就会有更严格的检查，我觉得在报错信息这一方面做的还可以。一些模块系统选项类型还支持合并（是个 `Monoid`），比如 `lib.types.lines`、`lib.types.attrsOf`，也比较省事。

~~然后好像没有了~~（

## 新的方案

分析了传统 Nix 模块系统的问题后，我们就可以针对性地设计方法来解决了。于是，我编写了 [ef](https://github.com/StarryReverie/ef-edsl)。

ef 的思路是在 Nix 模块系统之上增加一个新的抽象层，毕竟现在基于 Nix 模块系统的生态已经非常成熟了，重新实现一个 `nixpkgs/nixos` 模块集合太浪费时间了。ef 实现了一套新的 eDSL，用于编写高层的逻辑，使用一系列不同方法来解决 Nix 模块系统的问题，同时生成实际的 Nix 模块用于底层的配置。

### Nix 模块作为效应

ef 的名字实际上是 effectful feature 的缩写。在 Nix 模块系统中，配置的单元叫作模块，但是正如上文所述，我不喜欢这个名称，所以我把 ef 中的配置单元称为特性，即 feature。而 effectful feature 则说明 feature 是一个带有效应的计算过程。高层次的逻辑通过计算过程的组合表达，无需关注底层的配置细节。效应实际上就是各种 Nix 模块，在计算的过程中产生，被应用于系统配置。将纯粹的计算结果和效应分离，既可以使高层逻辑易于理解和分析，又可以保持对现有基于 Nix 模块系统的生态兼容。

我觉得这一想法应该很大程度受到 Haskell 的影响，因为在 Haskell 中，有大量的带有效应的计算过程。纯函数是没有效应的计算，而一些典型的上下文类型则需要获取额外的信息、会在计算的同时产生各种效应。Haskell 中常见的 `Writer w a`、`State s a` 都是这样的例子，前者会累积尝试“日志”的效应，而后者会产生“修改状态”的效应。同时，这些效应从不同的角度看也是不一样的，比如在上下文内部看，就好像某种效应，而在外部看（通过 `runWriter`、`runState`），则是相当于展开了这个上下文，计算结果和效应都只是普通的值。

再回到 ef 中，feature 就是这样的一种计算上下文 `Feature a`，通过 `runFeature` 就可以执行这个计算过程，然后就能收集到生成的 Nix 模块。在 `Feature` 里，Nix 模块是特殊的，而在 `runFeature` 之后，Nix 模块也只是普通的值，可以直接用于 `lib.evalModules`。

> [!NOTE]
> 我这里使用的是计算上下文这个词，而不是 `Monad`，是因为不一定所有的带上下文的计算都必须是 `Monad`，只不过在 Haskell 中大多数常见的上下文都具有 `Monad` 的能力。对于 feature 来说，它恰好不是 `Monad`。

### 配置单元的隔离

系统配置中的每一个功能应当的尽可能相互独立的，是一个个功能特性。就像 Cargo 中 crate 可以用 feature 来组合可选功能，ef 中也可以用 feature 来组合配置。

在我编写 NixOS 配置早期，我仅仅考虑一个 `nixosConfiguration`，整个配置只有少数的几个文件，按照大致的功能类别划分配置，比如 `hardware.nix`、`desktop.nix`、`service.nix`。当配置进化到需要考虑多机器时，这样的简单分类就暴露了其局限性，配置的复用变得更加困难。虽然我将大部分公共配置都迁移到了一个共享的 `modules` 目录并在各个机器的配置中导入，也没有从根本上解决问题。因为像 `desktop.nix` 这样的组织方式没有组合性。主机 A 需要启用一系列的桌面组件，主机 B 需要启用另外一套桌面组件，那么公共的 `desktop.nix` 需要写什么内容呢？如果写的是配置的并集，那么另外一个机器就难以关闭某些组件了，除非用上 `programs.xxx.enable = lib.mkForce false`。如果写的是交集，那么配置就会变得更加分散，假如以后再加入一个主机 C，需要启用一部分主机 A 上也启用但是主机 B 上不启用的组件，那么这部分重复又要怎么解决？

这个问题说明了 `desktop.nix` 这样的类别不是最基本的配置单元，feature 应当被尽可能地拆分开来，直到不可拆分。这时，在每一个主机配置中，就可以精确地选择要启用的 feature 集合，完全解决复用性差的问题。这也非常具有组合性，毕竟想要使用不同的 feature 只需要把这些 feature 都简单包括到一个集合中，而不需要通过一些奇怪的覆盖。这也说明了复用性建立在细粒度和组合性上。粒度越小，涉及的特殊关注点就越少，也就越泛用；而组合性则保证可以方便地在细粒度单元之上表达出任意复杂的功能。

那么我们为什么不进一步限制 feature 的访问范围呢？ef 中 feature 确实是被限制的。feature 的计算过程中，是不可以随意访问其他 feature 的内容的，所有的计算都在局部进行。因此，这里没有 `config` 参数可以任意访问其他 feature 的值，更没有 `lib.mkForce`。但是你或许也发现了一个问题，那就是作为效应的 Nix 模块是漏网之鱼，feature 完全可以把各种的副作用都放进 Nix 模块里，于是就绕过了这些限制。那么我也没有办法了，我也不知道要怎么限制 Nix 模块不能访问某一个地方的值。

但是这真的是一个问题吗？首先，效应是与纯粹计算隔离开来的，意味着效应里产生的东西根本不能影响到纯粹的计算过程，根本取不到！所以这些问题都是 Nix 模块的问题了。

### 依赖关系和数据流

既然隔离了 feature，feature 就不能随意使用其他 feature 的值了。但是总需要有方法让 feature 可以访问到数据。所以我的想法是显式声明 feature 之间的依赖关系，只有声明了依赖其他 feature，当前 feature 才可以访问其他 feature 的计算值。比如一个 `shell` feature 的计算值是所有抽象的 shell 配置，如 aliases、profile，然后 `bash` 和 `zsh` feature 想要使用这些值，那么 `bash` 和 `zsh` 就需要显式声明自己需要 `shell`。只有这样，`bash` 和 `zsh` 才可以从 `shell` feature 拿取数据。

这是一种主动的依赖关系，如果 `bash` 或 `zsh` 被启用了，那么 `shell` 也需要被启用，否则 `bash` 和 `zsh` 无法获得计算后的数据。在传统 Nix 模块系统中，这种宏观上的依赖关系并没有被显式建模，所以当包括 `shell` 的选项定义的模块没有被加载时，其他的模块只会报错不存在这样的选项，而不是报错依赖的配置单元没有被加载。

同时，为了使整个配置更灵活更易于扩展，还需要有一种被动依赖的关系。配置单元之间的紧耦合关系很大程度是因为一个 feature 仅仅是因为可能需要另外一个 feature 的值就主动依赖了那一个 feature。前一个 feature 本来应该可以在后一个 feature 不启用时也单独开启，但是主动依赖关系没有可选语义，导致了后一个 feature 被绑定到了前一个上。

还有更常见的场景是多个 features 需要产生某种类似的配置，比如多个应用都需要添加环境变量。这种问题有多种可能的方法，比如在一个 `environment` feature 中心化管理所有环境变量，这样虽然不需要依赖其他应用的 feature，却使得 `environment` 也必须为未启用的应用创建环境变量，同时未来新增其他应用配置也需要修改 `environment` feature。另外一种方法是在每个应用的 feature 输出中带上环境变量配置，`environment` feature 主动依赖这些应用，但是这样就无法灵活控制每个应用是否要启用了。

这就需要被动的依赖关系，即扩展关系，依赖方 feature 被动接收被依赖方的数据，被依赖方 feature 扩展依赖方 feature。扩展关系的双方之间没有严格的启用关系，彼此相互独立。而数据只有在双方都启用时才会流动。所以这就完美解决了上一个场景的问题，每一个应用 feature 声明自己会扩展 `environment` feature，`environment` feature 则把环境变量配置定义为一个扩展点。应用 feature 被启用后，就会像 `environment` feature 提供自己的配置，`environment` feature 可以统一接收所有的扩展数据。考虑增删应用 feature 的情况，只需要增加或删除那个应用的 feature，`environment` feature 完全不需要修改。扩展关系依赖非常优雅地表达了配置的内聚性和开闭原则。

最后，我觉得循环依赖是 evil 的，所以在 ef 中不可以存在循环依赖的 features。所以 features 之间的依赖关系就是一个 DAG，这样更容易分析。

## 展示

说了那么多理论，也该来点案例了。比如就以[配置一个编辑器](https://github.com/StarryReverie/ef-edsl/tree/main/tests/integration/editor-environment)为例。这个简单的 NixOS 配置中，需要配置 Helix 编辑器，设置其为默认编辑器（通过设置 `EDITOR` 和 `VISUAL`），添加 `vi` 和 `vim` 到 `hx` 的 zsh aliases。

### 核心实现

主要的 features 有 4 个：

- `shell`：通用的 shell aliases 和 profile 配置。
- `environment`：环境变量配置，会创建环境变量文件，并扩展 `shell` feature，使其在 profile 中加载环境变量。
- `helix`：Helix 编辑器本身的配置，同时其扩展了 `environment` 和 `shell`，向其提供环境变量和 alias 配置。
- `zsh`：具体的一个 shell，依赖 `shell` feature，把其中的通用配置写入 zsh 自身的专属配置文件中。

首先来看看 `shell` feature 的定义。这里 `schemas.value` 定义了 `shell` feature 的计算结果，`schemas.extensions.*` 定义了自己的扩展点的数据类型，此次有两个扩展点 `variables` 和 `profile`。`computation` 函数定义了自己的计算过程。在这个 feature 中，没有副作用产生，其只是把接收的所有扩展数据合并，然后作为自己的输出。因为这里的扩展点选项类型 `lib.types.attrsOf lib.types.str` 和 `lib.types.lines` 天生支持合并，所以在 `computation` 函数之外，ef 会自动合并同一个扩展点的数据然后再传入。

```nix
# features/shell.nix
{ lib, efLib, extraArgs, ... }:
{
  schemas.value = {
    aliases = lib.mkOption {
      type = lib.types.attrsOf lib.types.str;
    };

    profile = lib.mkOption {
      type = lib.types.lines;
    };
  };

  schemas.extensions."aliases" = lib.mkOption {
    type = lib.types.attrsOf lib.types.str;
  };

  schemas.extensions."profile" = lib.mkOption {
    type = lib.types.lines;
  };

  computation = { requisites, extensions, ... }: {
    value = {
      aliases = extensions."aliases";

      profile = extensions."profile";
    };
  };
}
```

接下来是 `zsh` 的实现。`zsh` 因为声明了对 `shell` feature 的依赖关系，所以可以使用 `requisites."shell"` 获得 `shell` feature 的 `value`。`zsh` feature 是真的要创建配置文件了，所以使用 `effects."nixos"` 定义了一个 NixOS 模块。

```nix
{ lib, efLib, extraArgs, ... }:
{
  requires = [
    (efLib.useImplicitly "shell")
  ];

  computation = { requisites, extensions, ... }: {
    effects."nixos" = { config, pkgs, ... }: {
      programs.zsh.enable = true;

      users.users."root".shell = config.programs.zsh.package;

      users.users."root".maid = {
        file.home.".zprofile".text = requisites."shell"."profile";

        file.home.".zshrc".text = lib.strings.concatMapAttrsStringSep "\n" (
          k: v: "alias -- ${k}=${lib.strings.escapeShellArg v}"
        ) requisites."shell"."aliases";
      };
    };
  };
}
```

然后是 `environment` 的定义。这里的 `computation` 里可以看到扩展的方法，`environment` 扩展了 `shell` 的 `"profile"` 扩展点，在其中加入加载环境变量的脚本。

```nix
{ lib, efLib, extraArgs, ... }:
{
  extends = [
    "shell"
  ];

  schemas.extensions."variables" = {
    anySession = lib.mkOption {
      type = lib.types.attrsOf lib.types.str;
      default = { };
    };
  };

  computation = { requisites, extensions, ... }: {
    extensions."shell"."profile" = ''
      source <(${extraArgs.pkgs.systemd}/lib/systemd/user-environment-generators/30-systemd-environment-d-generator)
    '';

    effects."nixos" = { config, pkgs, ... }: {
      users.users."root".maid = {
        file.xdg_config."environment.d/60-custom-session-vars.conf".text =
          lib.strings.concatMapAttrsStringSep "\n" (k: v: "${k}=${v}")
            extensions."variables".anySession;
      };
    };
  };
}
```

最后一个是 `helix` 的实现。

```nix
{ lib, efLib, extraArgs, ... }:
{
  extends = [
    "environment"
    "shell"
  ];

  computation = { requisites, extensions, ... }: {
    extensions."environment"."variables" = {
      anySession = {
        "EDITOR" = "hx";
        "VISUAL" = "hx";
      };
    };

    extensions."shell"."aliases" = {
      "helix" = "hx";
      "vi" = "hx";
      "vim" = "hx";
    };

    effects."nixos" = { config, pkgs, ... }: {
      users.users."root".maid = {
        packages = [ pkgs.helix ];

        file.xdg_config."helix/config.toml".text = ''
          [editor.statusline.mode]
          insert = "INSERT"
          normal = "NORMAL"
          select = "SELECT"
        '';
      };
    };
  };
}
```

### 执行获得 NixOS 模块

在 features 之外，需要使用 `runFeatures` 来执行计算并产生效应。虽然以下代码是集成测试用的代码，但是其核心内容也展示了如何获得一个 `lib.nixosSystem` 可用的 NixOS 模块。

```nix
{ inputs, pkgs, efApi }:
let
  features = {
    "environment" = import ./features/environment.nix;
    "helix" = import ./features/helix.nix;
    "miscellaneous" = import ./features/miscellaneous.nix;
    "shell" = import ./features/shell.nix;
    "zsh" = import ./features/zsh.nix;
  };

  runResult = efApi.runFeatures {
    enabledFeatures = [
      "environment"
      "helix"
      "miscellaneous"
      "zsh"
    ];
    extraArgs = { inherit inputs pkgs; };
  } features;
in
{
  module = (efApi.effectsToNixModules runResult)."nixos";
  testScript = builtins.readFile ./test-script.py;
}
```

`runFeatures` 接受所有可用的 features 和需要显式启用的 feature 名称，然后就可以自动解析依赖关系，以拓扑序依次执行各个 feature，并累积产生的效应（在这里是 NixOS 模块）。执行结束后，使用 `effectsToNixModules` 把结果中的 NixOS 模块集合合并转换为一个 NixOS 模块，只要作为 `lib.nixosSystem` 的 `modules` 参数的一个列表元素即可。

## Typeclass 分析

既然都说了那么多效应什么的 buzzwords 了，~~不趁此机会故弄玄虚一下就没意思了~~（

> [!WARNING]
> 作者不是专业的 Programming Language 研究人士，以下内容可能存在错误。

### Feature 不是 Monad

在上文对 feature 计算的描述里，给了我们一种 feature 很像 `Writer w a` `Monad` 的感觉。毕竟 `Writer` 的执行也是在求值过程中累积产生某种东西 `w`。`Writer` 要求 `w` 是 `Monoid` 的实例，而我们对比一下 feature 产生的 Nix 模块，也是一个 `Monoid`，因为任意的两个模块 `moduleA` 和 `moduleB` 都可以使用 `{ imports = [ moduleA moduleB ]; }` 来合并。

然后再看上面的展示用的例子，把它改写成 Haskell 的样子。ef 实际上把数据流拆分成了多条，所以为了写起来更简单，我们把 feature 的 `value` 和 `extensions` 合并成一个计算结果。改写大概如下：

```haskell
newtype Feature mod a = Feature
    { runFeature :: (a, mod)
    }

nixosConfiguration :: Feature NixOSModule ()
nixosConfiguration = do
    helixRes <- helix
    environmentRes <- environment helixRes
    shellRes <- shell environmentRes helixRes
    zshRes <- zsh shellRes
    pure ()
```

看上去好像很有道理！吗？然而在 ef 中，feature 的执行方式不支持 `Monad`。经过 feature 可以被实现为 `Monad`，但是这样就再也无法静态分析 feature 之间的依赖关系了。以上的 `do`-notation 代码虽然在语义上是静态的，按照拓扑序顺序执行了每一个 feature，但是 `Monad` 的能力完全可以做到从在之前的值动态地生成下一个 feature。

另一方面，如果 feature 是 `Monad` 的话，就可以使用 monadic 函数表示每个 feature，并用 `>>=` 来构建依赖图。在 ef 中，每个 feature 却用 `requires` 和 `extends` 声明静态依赖关系。至于 `>>=` 就根本没有实现（其实哪怕是 `Functor` 和 `Applicative` 都没有直接的实现）。

总体上来说，就是 ef 中的 feature 的实现故意限制了它的能力，也因此获得了更好的静态分析依赖关系的能力、更简单的执行模型。

### Arrow

已经可以从标题上猜出来 feature 其实是 `Arrow` 了。`Arrow` 也表示了一种计算的过程，能力介于 `Applicative` 和 `Monad` 之间。

对于 `Applicative` 来说，控制结构和数据流是完全固定的，通过 `<*>` 构建出来的嵌套 `Applicative` 结构就好像一棵树。就比如 `f (a -> b -> c) <*> f a <*> f b`，`f (a -> b -> c)` 是一个分支节点，`f a` 和 `f b` 就是它的两个子节点。数据只能从子节点向父节点传递，`f a` 和 `f b` 之间不能相互交流，`f a` 和 `f b` 也不能使用 `f (a -> b -> c)`。

对于 `Monad` 来说，一切都显得非常自由。这里没有固定的控制流和数据流，只有当前的 `mx` 和 monadic 函数 `k`。`mx >>= k` 可以产生任意的新 `Monad` 作为下一步的计算，而先前的数据也可以随意地引用，比如 `mx >>= (\a -> k1 a >>= (\b -> k2 a b))` 这样的简单例子。`Monad` 虽然没有显式的控制结构关系，却包含了所有可能的控制结构关系。

而 `Arrow` 能力介于它们之间，它的结构是一个 DAG。`Arrow a` 约束的类型 `a` 的 kind 是 `* -> * -> *`，即对于 `a b c`，表示一种输入 `b` 输出 `c` 的计算过程。

```haskell
class Category a => Arrow (a :: Type -> Type -> Type) where
    arr :: (b -> c) -> a b c
    first :: a b c -> a (b, d) (c, d)
    second :: a b c -> a (d, b) (d, c)
    (***) :: a b c -> a b' c' -> a (b, b') (c, c')
    (&&&) :: a b c -> a b c' -> a b (c, c')
```

`arr` 提升一个纯函数为 `Arrow`。`first` 和 `second` 分别把一个 `Arrow` 扩展为对二元组的第一个和第二个元素做处理的 `Arrow`。`(***)` 把两个 `Arrow` 合并为一个并行的更大的 `Arrow`，`(&&&)` 把一个输入同时传递给两个 `Arrow`。这就是组合出 DAG 数据流的能力。

现在试着把 feature 建模成 `Arrow`，并且用上 `proc`-notation：

```haskell
newtype Feature mod i o = Feature
    { runFeature :: i -> (o, mod)
    }

instance (Monoid mod) => Category (Feature mod) where
    id = Feature $ \x -> (x, mempty)
    f . g = Feature $ \x ->
        let (y, mod1) = runFeature g x
            (z, mod2) = runFeature f y
        in  (z, mod1 `mappend` mod2)

instance (Monoid mod) => Arrow (Feature mod) where
    arr f = Feature $ \x -> (f x, mempty)
    f *** g = Feature $ \(x, y) ->
        let (z, mod1) = runFeature f x
            (w, mod2) = runFeature g y
        in  ((z, w), mod1 `mappend` mod2)

nixosConfiguration :: Feature NixOSModule () ()
nixosConfiguration = proc _ -> do
    helixRes <- helix -< ()
    environmentRes <- environment -< helixRes
    shellRes <- shell -< (environmentRes, helixRes)
    zshRes <- zsh -< shellRes
    returnA -< ()
```

这样在 `nixosConfiguration` 里就是更声明式地构建依赖关系 DAG 了。尽管在 ef 的实现里依然没有给 feature 实现 `Category` 和 `Arrow` 的方法（不实用且 Nix 中性能糟糕），但是 `requires` 和 `extends` 的声明本质却和 `proc`-notation 如出一辙，尽管实际的数据流有拆分成 `value` 和多个 `extensions`。

所以说，feature 是一个 `Arrow`！（好像不太严谨）

## 总结

后续就是重构 NixOS 配置的时间了，希望配置能够比之前更干净。

By the way，其实 ef 这个名称 neta 的是 [ef - a fairy tale of two](https://en.wikipedia.org/wiki/Ef:_A_Fairy_Tale_of_the_Two)。
