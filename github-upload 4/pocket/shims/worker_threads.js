module.exports = { isMainThread: true, Worker: class { constructor(){ throw new Error('one thread here'); } }, parentPort: null, workerData: null };
