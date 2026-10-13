import { readFileSync } from "fs";
import { Kafka, logLevel } from "kafkajs";
import { config } from "./config";

const kafka = new Kafka({
  clientId: "sistema-tracking",
  brokers: config.kafkaBrokers,
  logLevel: logLevel.ERROR,
  ssl: {
    ca: [readFileSync(config.kafkaCaCertPath, "utf-8")],
  },
  sasl: {
    mechanism: "scram-sha-512",
    username: config.kafkaUsername,
    password: config.kafkaPassword,
  },
});

export const productor = kafka.producer();
