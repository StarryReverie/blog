---
title: Sunday, December 20, 2026 - 23:49
date: 2026-12-20T23:49:49+08:00
draft: false
math: false
---

在 Rust 的并发编程中，channel 是一个很好的同步工具。不过在我编写了几个项目之后，我觉得 Rust 中的 channel 的 ergonomics 比较一般。

第一个问题是 channel 没有变换数据的能力。一个 channel 被定义为 `(Sender<T>, Receiver<T>)`，那么传输的数据就只能是 `T`。但是很多时候，channel 两端使用的最适合的数据形状并不统一。这就导致其中一端必须使用与自己不那么适配的数据类型，在每个地方都要写变换代码。典型场景就是 Actor 模型，两个 Actor 之间通信到底用哪一端的事件类型？尽管 channel 一般使用接收端的类型，但是这有可能造成发送端的代码实现与接收端耦合。

Rust 的 channel 具有天生的优势，那就是 `Sender<T>` 和 `Receiver<T>` 是分离的类型，所以 `Sender<T>` 和 `Receiver<T>` 可以各自做数据变换。`Sender<T>` 是一个 `Contravariant` Functor，`contramap :: (a -> b) -> f b -> f a` 就是数据的预处理，`Receiver<T>` 是一个 Covariant `Functor`，`map :: (a -> b) -> f a -> f b` 就是数据的后处理。只要实现了它们，channel 两端无缝使用自己想要的数据类型。

第二个问题是 channel 没有组合性。我们或许已经习惯了 `tokio::sync::broadcast` 和 `tokio::select!`，但是如果 channel 自己本身就可以组合出这些效果呢？`Sender<T>` 和 `Receiver<T>` 都可以是 `Semigroup`。对于 `Sender<T>` 来说，就是把两个 `Sender<T>` 合并为一个，发送时被合并到 `Sender<T>` 同时发送。对于 `Receiver<T>` 来说，就是合并出一个同时订阅两个 `Receiver<T>` 的 `Receiver<T>`，其中任意一个被合并的 `Receiver<T>` 接收到数据了这个合并后 `Receiver<T>` 就返回数据。

`Receiver<T>` 的 `Semigroup` 性质配合上 `Functor` 则更加强大，我们可以轻松用以下代码代替 `tokio::select!`：

```rust
enum Message {
    A(MessageA),
    B(MessageB),
}

let rx_a: Receiver<MessageA> = todo!();
let rx_b: Receiver<MessageB> = todo!();
let rx = Receiver::merge(rx_a.map(Message::A), rx_b.map(Message::B));

match rx.recv() {
    Message::A(_) => todo!(),
    Message::B(_) => todo!(),
}
```

我们甚至可以再开一点脑洞，上面说的 `tokio::broadcast` 和 `tokio::select!` 只是 `Sender<T>` 的 all 语义和 `Receiver<T>` 的 any 语义，它们完全可以有另外一种 `Semigroup` 实现。`Sender<T>` 的 any 语义就是挑选一个 channel 发送，这就很适合向线程池 worker 分派任务。`Receiver<T>` 的 all 语义就是同时等待两个 channel 的数据，相当于 `futures::join!`。
