use anyhow::{bail, Result};
use rand::{RngCore, SeedableRng};
use rand_chacha::ChaCha8Rng;
use std::collections::HashMap;

enum Store {
    Dense(Vec<u32>),
    Sparse(HashMap<u32, u32>),
}

pub struct Order {
    rng: ChaCha8Rng,
    base: usize,
    len: usize,
    next: usize,
    store: Store,
}

impl Order {
    pub fn new(key: &[u8; 32], base: usize, len: usize, expected: usize) -> Result<Self> {
        if len > u32::MAX as usize {
            bail!("This carrier is too large to index.");
        }
        let store = if expected.saturating_mul(6) >= len {
            Store::Dense((0..len as u32).collect())
        } else {
            Store::Sparse(HashMap::with_capacity(expected.saturating_mul(2)))
        };
        Ok(Self { rng: ChaCha8Rng::from_seed(*key), base, len, next: 0, store })
    }

    pub fn reserve(&mut self, more: usize) {
        let wanted = (self.next + more).saturating_mul(6) >= self.len;
        if let (true, Store::Sparse(m)) = (wanted, &self.store) {
            let dense = (0..self.len as u32).map(|k| m.get(&k).copied().unwrap_or(k)).collect();
            self.store = Store::Dense(dense);
        }
    }

    fn uniform(&mut self, range: u64) -> u64 {
        let zone = range.wrapping_neg() % range;
        loop {
            let v = self.rng.next_u64();
            if v >= zone {
                return v % range;
            }
        }
    }

    pub fn take(&mut self, count: usize) -> Result<Vec<usize>> {
        if self.next + count > self.len {
            bail!("The carrier ran out of room.");
        }
        let mut out = Vec::with_capacity(count);
        for _ in 0..count {
            let i = self.next;
            let j = i + self.uniform((self.len - i) as u64) as usize;
            let picked = match &mut self.store {
                Store::Dense(a) => {
                    a.swap(i, j);
                    a[i]
                }
                Store::Sparse(m) => {
                    let at_i = m.remove(&(i as u32)).unwrap_or(i as u32);
                    if j == i {
                        at_i
                    } else {
                        let at_j = m.get(&(j as u32)).copied().unwrap_or(j as u32);
                        m.insert(j as u32, at_i);
                        at_j
                    }
                }
            };
            out.push(self.base + picked as usize);
            self.next += 1;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn dense_and_sparse_agree() {
        let key = [3u8; 32];
        let mut dense = Order::new(&key, 10, 5000, 5000).unwrap();
        let mut sparse = Order::new(&key, 10, 5000, 1).unwrap();
        assert!(matches!(dense.store, Store::Dense(_)));
        assert!(matches!(sparse.store, Store::Sparse(_)));
        for n in [1, 7, 300, 1200] {
            assert_eq!(dense.take(n).unwrap(), sparse.take(n).unwrap());
        }
    }

    #[test]
    fn full_permutation_covers_every_slot_once() {
        let mut o = Order::new(&[1u8; 32], 128, 4096, 1).unwrap();
        let all = o.take(4096).unwrap();
        let set: HashSet<usize> = all.iter().copied().collect();
        assert_eq!(set.len(), 4096);
        assert!(all.iter().all(|&p| (128..128 + 4096).contains(&p)));
        assert!(o.take(1).is_err());
    }

    #[test]
    fn key_changes_the_order() {
        let a = Order::new(&[1u8; 32], 0, 100_000, 64).unwrap().take(64).unwrap();
        let b = Order::new(&[2u8; 32], 0, 100_000, 64).unwrap().take(64).unwrap();
        assert_ne!(a, b);
    }

    #[test]
    fn order_is_pinned() {
        let got = Order::new(&[7u8; 32], 128, 1_000_000, 8).unwrap().take(8).unwrap();
        assert_eq!(got, PINNED);
    }

    const PINNED: [usize; 8] = [703204, 444107, 267071, 442878, 824981, 420164, 885019, 354895];
}
