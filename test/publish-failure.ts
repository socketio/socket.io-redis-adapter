import { Server } from "socket.io";
import expect = require("expect.js");
import { createAdapter, RedisAdapter } from "../lib";
import { sleep } from "./util";

describe("publish failure", () => {
  let io: Server;
  let adapter: RedisAdapter;
  let publishCount: number;
  let unhandledRejections: Error[];
  let mochaListeners: NodeJS.UnhandledRejectionListener[];

  const onUnhandledRejection = (err: Error) => unhandledRejections.push(err);

  beforeEach(() => {
    publishCount = 0;
    unhandledRejections = [];

    // collect the rejections ourselves, so that they are attributed to the right test
    mochaListeners = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", onUnhandledRejection);

    const pubClient = {
      publish() {
        publishCount++;
        return Promise.reject(new Error("Connection is closed."));
      },
      on() {},
      off() {},
    };
    const subClient = {
      psubscribe() {},
      subscribe() {},
      punsubscribe() {},
      unsubscribe() {},
      on() {},
      off() {},
    };

    io = new Server({
      adapter: createAdapter(pubClient, subClient, { requestsTimeout: 50 }),
    });
    adapter = io.of("/").adapter as RedisAdapter;
    // two servers, so that the adapter does not skip the requests
    adapter.serverCount = () => Promise.resolve(2);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandledRejection);
    mochaListeners.forEach((listener) =>
      process.on("unhandledRejection", listener)
    );
    adapter.close();
  });

  const operations: Record<string, () => unknown> = {
    emit: () => io.emit("test"),
    "emit with acknowledgement": () => io.timeout(50).emit("test", () => {}),
    socketsJoin: () => io.socketsJoin("room1"),
    socketsLeave: () => io.socketsLeave("room1"),
    disconnectSockets: () => io.disconnectSockets(),
    serverSideEmit: () => io.serverSideEmit("test"),
    "serverSideEmit with acknowledgement": () =>
      io.serverSideEmit("test", () => {}),
    fetchSockets: () => io.fetchSockets().catch(() => {}), // times out
    allRooms: () => adapter.allRooms().catch(() => {}), // times out
  };

  Object.keys(operations).forEach((name) => {
    it(`does not trigger an unhandled rejection (${name})`, async () => {
      operations[name]();
      await sleep(100);

      expect(publishCount).to.be(1);
      expect(unhandledRejections).to.eql([]);
    });
  });

  it("supports a client which does not return a promise (redis@3)", () => {
    adapter.pubClient.publish = () => {
      publishCount++;
      return true;
    };

    io.emit("test");

    expect(publishCount).to.be(1);
  });
});
