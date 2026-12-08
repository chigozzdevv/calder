/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/calder.json`.
 */
export type Calder = {
  "address": "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1",
  "metadata": {
    "name": "calder",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Calder: an underwriting layer for Solana perps and prediction apps"
  },
  "instructions": [
    {
      "name": "addBond",
      "discriminator": [
        67,
        104,
        1,
        227,
        44,
        237,
        39,
        95
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "bond"
          ]
        },
        {
          "name": "bond",
          "writable": true
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "addTags",
      "discriminator": [
        106,
        83,
        212,
        1,
        53,
        120,
        78,
        235
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "addition",
          "type": {
            "defined": {
              "name": "tagAddition"
            }
          }
        }
      ]
    },
    {
      "name": "adjustPosition",
      "discriminator": [
        252,
        204,
        100,
        129,
        67,
        31,
        137,
        242
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "adjustment",
          "type": {
            "defined": {
              "name": "adjustment"
            }
          }
        }
      ]
    },
    {
      "name": "autoRenewPosition",
      "discriminator": [
        160,
        211,
        98,
        93,
        168,
        119,
        75,
        223
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "keeperUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "bindBinaryClaim",
      "discriminator": [
        70,
        224,
        210,
        130,
        80,
        242,
        161,
        219
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "appAddress",
          "signer": true,
          "optional": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "unit",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "group",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "claim",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "order.nonce"
              }
            ]
          }
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "binaryMarket"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "order",
          "type": {
            "defined": {
              "name": "claimOrder"
            }
          }
        },
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "signerApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "bindEventClaim",
      "discriminator": [
        223,
        159,
        203,
        98,
        161,
        64,
        1,
        153
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "appAddress",
          "signer": true,
          "optional": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "relayer"
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "claim",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "order.nonce"
              }
            ]
          }
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "eventMarket"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "order",
          "type": {
            "defined": {
              "name": "claimOrder"
            }
          }
        },
        {
          "name": "update",
          "type": {
            "defined": {
              "name": "signedUpdate"
            }
          }
        },
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "signerApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "bindPosition",
      "discriminator": [
        36,
        190,
        50,
        82,
        68,
        195,
        129,
        80
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "appAddress",
          "signer": true,
          "optional": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "order.nonce"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "perpMarket"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "order",
          "type": {
            "defined": {
              "name": "perpOrder"
            }
          }
        },
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "bindApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "cancelBackingWithdrawal",
      "discriminator": [
        240,
        187,
        59,
        111,
        233,
        66,
        82,
        171
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "backing",
          "writable": true
        },
        {
          "name": "request",
          "writable": true
        },
        {
          "name": "lockedBacking",
          "writable": true
        },
        {
          "name": "ownerTokens",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "cancelChange",
      "discriminator": [
        100,
        30,
        4,
        148,
        3,
        244,
        243,
        168
      ],
      "accounts": [
        {
          "name": "guardian",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "admin",
          "writable": true
        },
        {
          "name": "change",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "cancelWithdrawal",
      "discriminator": [
        183,
        104,
        181,
        250,
        28,
        128,
        210,
        70
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "request",
          "writable": true
        },
        {
          "name": "lockedShares",
          "writable": true
        },
        {
          "name": "ownerShares",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "capPosition",
      "discriminator": [
        214,
        63,
        70,
        236,
        32,
        144,
        42,
        163
      ],
      "accounts": [
        {
          "name": "keeper",
          "signer": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "keeperUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "closePosition",
      "discriminator": [
        123,
        134,
        81,
        0,
        49,
        68,
        98,
        98
      ],
      "accounts": [
        {
          "name": "closer",
          "signer": true
        },
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "perpMarket"
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "size",
          "type": {
            "option": "u64"
          }
        },
        {
          "name": "limitPrice",
          "type": {
            "option": "u64"
          }
        },
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "signerApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "closeUpgradeBuffer",
      "discriminator": [
        236,
        125,
        119,
        188,
        84,
        47,
        236,
        62
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "buffer",
          "writable": true
        },
        {
          "name": "loader",
          "address": "BPFLoaderUpgradeab1e11111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "collectAppFees",
      "discriminator": [
        222,
        206,
        15,
        9,
        194,
        167,
        161,
        46
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "app"
          ]
        },
        {
          "name": "app",
          "writable": true
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "collectProtocolFees",
      "discriminator": [
        22,
        67,
        23,
        98,
        150,
        178,
        70,
        220
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "destination",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "completeBackingWithdrawals",
      "discriminator": [
        240,
        37,
        43,
        224,
        218,
        136,
        146,
        44
      ],
      "accounts": [
        {
          "name": "app",
          "writable": true,
          "relations": [
            "backing"
          ]
        },
        {
          "name": "backing",
          "writable": true
        },
        {
          "name": "backingMint",
          "writable": true
        },
        {
          "name": "lockedBacking",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "completeWithdrawals",
      "discriminator": [
        92,
        94,
        225,
        17,
        205,
        183,
        16,
        104
      ],
      "accounts": [
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "shareMint",
          "writable": true
        },
        {
          "name": "lockedShares",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "councilPostResult",
      "discriminator": [
        144,
        115,
        232,
        76,
        228,
        252,
        194,
        100
      ],
      "accounts": [
        {
          "name": "council",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "result",
          "type": {
            "defined": {
              "name": "eventResult"
            }
          }
        }
      ]
    },
    {
      "name": "createBinaryMarket",
      "discriminator": [
        177,
        184,
        109,
        222,
        136,
        20,
        204,
        161
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "app"
          ]
        },
        {
          "name": "app",
          "writable": true
        },
        {
          "name": "feed"
        },
        {
          "name": "unit",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  110,
                  105,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "feed"
              },
              {
                "kind": "arg",
                "path": "expiresAt"
              }
            ]
          }
        },
        {
          "name": "group",
          "writable": true
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "app.markets",
                "account": "app"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "strike",
          "type": "u64"
        },
        {
          "name": "direction",
          "type": {
            "defined": {
              "name": "direction"
            }
          }
        },
        {
          "name": "expiresAt",
          "type": "i64"
        }
      ]
    },
    {
      "name": "createEventMarket",
      "discriminator": [
        104,
        208,
        210,
        127,
        5,
        124,
        136,
        115
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "app"
          ]
        },
        {
          "name": "app",
          "writable": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "venue"
        },
        {
          "name": "category"
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "app.markets",
                "account": "app"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "listing",
          "type": {
            "defined": {
              "name": "listing"
            }
          }
        }
      ]
    },
    {
      "name": "createPerpMarket",
      "discriminator": [
        118,
        193,
        59,
        45,
        180,
        189,
        98,
        148
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "app"
          ]
        },
        {
          "name": "app",
          "writable": true
        },
        {
          "name": "feed"
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "app"
              },
              {
                "kind": "account",
                "path": "app.markets",
                "account": "app"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "maxLeverage",
          "type": "u64"
        },
        {
          "name": "maxMoveBps",
          "type": "u64"
        }
      ]
    },
    {
      "name": "cutRelayerBond",
      "discriminator": [
        205,
        187,
        40,
        44,
        143,
        251,
        222,
        77
      ],
      "accounts": [
        {
          "name": "council",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "update",
          "type": {
            "defined": {
              "name": "signedUpdate"
            }
          }
        },
        {
          "name": "trades",
          "type": {
            "option": {
              "defined": {
                "name": "venueTrades"
              }
            }
          }
        }
      ]
    },
    {
      "name": "decideDispute",
      "discriminator": [
        67,
        202,
        230,
        141,
        182,
        152,
        203,
        229
      ],
      "accounts": [
        {
          "name": "council",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "dispute",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "resolverBond",
          "writable": true
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "disputerUsdc",
          "writable": true
        },
        {
          "name": "resolverUsdc",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "venueResult",
          "type": {
            "defined": {
              "name": "eventResult"
            }
          }
        }
      ]
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "shareMint",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "ownerShares",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "depositBacking",
      "discriminator": [
        244,
        90,
        46,
        193,
        148,
        134,
        105,
        252
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "backing"
          ]
        },
        {
          "name": "backing",
          "writable": true
        },
        {
          "name": "backingMint",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "ownerTokens",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "disputeResult",
      "discriminator": [
        123,
        38,
        138,
        180,
        219,
        102,
        23,
        181
      ],
      "accounts": [
        {
          "name": "disputer",
          "writable": true,
          "signer": true
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "dispute",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  105,
                  115,
                  112,
                  117,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "market"
              }
            ]
          }
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "disputerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "executeCategoryChange",
      "discriminator": [
        186,
        27,
        236,
        18,
        126,
        221,
        28,
        26
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "category",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  97,
                  116,
                  101,
                  103,
                  111,
                  114,
                  121
                ]
              },
              {
                "kind": "arg",
                "path": "name"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        }
      ]
    },
    {
      "name": "executeFeedListing",
      "discriminator": [
        153,
        152,
        112,
        121,
        217,
        96,
        10,
        254
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "feed",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  101,
                  101,
                  100
                ]
              },
              {
                "kind": "arg",
                "path": "pythFeedId"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "pythFeedId",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "executeFeedUpdate",
      "discriminator": [
        72,
        152,
        22,
        1,
        231,
        76,
        0,
        153
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "feed",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "executeRelayerChange",
      "discriminator": [
        131,
        228,
        205,
        216,
        24,
        18,
        78,
        103
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "relayer",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  108,
                  97,
                  121,
                  101,
                  114
                ]
              },
              {
                "kind": "arg",
                "path": "relayerKey"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "relayerKey",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "executeResolverChange",
      "discriminator": [
        206,
        19,
        202,
        129,
        130,
        182,
        173,
        194
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "resolver",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  111,
                  108,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "arg",
                "path": "resolverKey"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "resolverKey",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "executeRoleChange",
      "discriminator": [
        19,
        238,
        245,
        38,
        205,
        125,
        75,
        224
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "executeUpgrade",
      "discriminator": [
        205,
        219,
        100,
        218,
        66,
        39,
        215,
        24
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "program",
          "writable": true,
          "address": "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1"
        },
        {
          "name": "programData",
          "writable": true
        },
        {
          "name": "buffer",
          "writable": true
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        },
        {
          "name": "clock",
          "address": "SysvarC1ock11111111111111111111111111111111"
        },
        {
          "name": "loader",
          "address": "BPFLoaderUpgradeab1e11111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "executeVenueChange",
      "discriminator": [
        205,
        32,
        15,
        13,
        17,
        68,
        236,
        123
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true
        },
        {
          "name": "venue",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  110,
                  117,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "name"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        }
      ]
    },
    {
      "name": "initializeProtocol",
      "discriminator": [
        188,
        233,
        252,
        106,
        134,
        146,
        202,
        91
      ],
      "accounts": [
        {
          "name": "deployer",
          "writable": true,
          "signer": true
        },
        {
          "name": "program",
          "address": "9aoAZYDb1nEBgymJ96EBze4iRmM6WnKfma2kAPVUS7m1"
        },
        {
          "name": "programData",
          "writable": true
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "writable": true,
          "address": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
        },
        {
          "name": "loader",
          "address": "BPFLoaderUpgradeab1e11111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "roles",
          "type": {
            "defined": {
              "name": "protocolRoles"
            }
          }
        }
      ]
    },
    {
      "name": "initializeVault",
      "discriminator": [
        48,
        191,
        163,
        44,
        71,
        129,
        63,
        164
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "address": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
        },
        {
          "name": "vaultTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "shareMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "lockedShares",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  99,
                  107,
                  101,
                  100,
                  45,
                  115,
                  104,
                  97,
                  114,
                  101,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "liquidatePosition",
      "discriminator": [
        187,
        74,
        229,
        149,
        102,
        81,
        221,
        68
      ],
      "accounts": [
        {
          "name": "liquidator",
          "signer": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "owner",
          "writable": true
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "liquidatorUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "markBinaryMarket",
      "discriminator": [
        212,
        32,
        87,
        232,
        35,
        1,
        140,
        221
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "unit",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "group",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        }
      ],
      "args": []
    },
    {
      "name": "markEventMarket",
      "discriminator": [
        111,
        177,
        239,
        150,
        78,
        218,
        184,
        83
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "relayer"
        },
        {
          "name": "secondRelayer",
          "optional": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "update",
          "type": {
            "defined": {
              "name": "signedUpdate"
            }
          }
        },
        {
          "name": "secondUpdate",
          "type": {
            "option": {
              "defined": {
                "name": "signedUpdate"
              }
            }
          }
        }
      ]
    },
    {
      "name": "markPerpMarket",
      "discriminator": [
        158,
        250,
        6,
        199,
        222,
        26,
        183,
        246
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "priceUpdate"
        }
      ],
      "args": []
    },
    {
      "name": "postFallbackWindow",
      "discriminator": [
        237,
        78,
        239,
        4,
        84,
        190,
        113,
        227
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "feed",
          "relations": [
            "market"
          ]
        },
        {
          "name": "twapUpdate"
        }
      ],
      "args": []
    },
    {
      "name": "postResult",
      "discriminator": [
        209,
        11,
        193,
        110,
        192,
        1,
        142,
        9
      ],
      "accounts": [
        {
          "name": "resolverKey",
          "signer": true
        },
        {
          "name": "resolver",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  111,
                  108,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "resolverKey"
              }
            ]
          }
        },
        {
          "name": "bond"
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "result",
          "type": {
            "defined": {
              "name": "eventResult"
            }
          }
        }
      ]
    },
    {
      "name": "postVenueChange",
      "discriminator": [
        226,
        239,
        195,
        198,
        16,
        33,
        235,
        229
      ],
      "accounts": [
        {
          "name": "resolverKey",
          "signer": true
        },
        {
          "name": "resolver",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  111,
                  108,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "resolverKey"
              }
            ]
          }
        },
        {
          "name": "bond"
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "venueClosesAt",
          "type": {
            "option": "i64"
          }
        }
      ]
    },
    {
      "name": "queueChange",
      "discriminator": [
        86,
        150,
        134,
        232,
        202,
        133,
        157,
        253
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "change",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  104,
                  97,
                  110,
                  103,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "protocol.changes",
                "account": "protocol"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "action",
          "type": {
            "defined": {
              "name": "changeAction"
            }
          }
        }
      ]
    },
    {
      "name": "redeemClaim",
      "discriminator": [
        136,
        107,
        133,
        4,
        176,
        107,
        153,
        239
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "claim",
          "writable": true
        },
        {
          "name": "market",
          "relations": [
            "claim"
          ]
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "registerApp",
      "discriminator": [
        5,
        248,
        20,
        126,
        12,
        159,
        9,
        242
      ],
      "accounts": [
        {
          "name": "appAddress"
        },
        {
          "name": "appProgram"
        },
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "app",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  112,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "protocol.apps",
                "account": "protocol"
              }
            ]
          }
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "backingMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103,
                  45,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "lockedBacking",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  99,
                  107,
                  101,
                  100,
                  45,
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "registration",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  103,
                  114,
                  97,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "appProgram"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "registerRelayer",
      "discriminator": [
        98,
        213,
        0,
        0,
        27,
        134,
        109,
        48
      ],
      "accounts": [
        {
          "name": "relayerKey",
          "signer": true
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "relayer",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  108,
                  97,
                  121,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "relayerKey"
              }
            ]
          }
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "registerResolver",
      "discriminator": [
        76,
        101,
        253,
        229,
        153,
        242,
        212,
        230
      ],
      "accounts": [
        {
          "name": "resolverKey",
          "signer": true
        },
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "resolver",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  115,
                  111,
                  108,
                  118,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "resolverKey"
              }
            ]
          }
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "bond",
          "writable": true
        },
        {
          "name": "bondTokens",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  111,
                  110,
                  100,
                  45,
                  116,
                  111,
                  107,
                  101,
                  110,
                  115
                ]
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "registerSignerApp",
      "discriminator": [
        209,
        107,
        14,
        255,
        225,
        103,
        221,
        173
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "app",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  112,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "protocol.apps",
                "account": "protocol"
              }
            ]
          }
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "backingMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103,
                  45,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "lockedBacking",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  111,
                  99,
                  107,
                  101,
                  100,
                  45,
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "feeBps",
          "type": "u64"
        },
        {
          "name": "signer",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "renewPosition",
      "discriminator": [
        160,
        43,
        199,
        114,
        148,
        31,
        60,
        194
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "appAddress",
          "signer": true,
          "optional": true
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "position"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "signerApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "requestBackingWithdrawal",
      "discriminator": [
        62,
        168,
        121,
        8,
        170,
        188,
        36,
        138
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "backing",
          "writable": true
        },
        {
          "name": "ownerTokens",
          "writable": true
        },
        {
          "name": "lockedBacking",
          "writable": true
        },
        {
          "name": "request",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  105,
                  116,
                  104,
                  100,
                  114,
                  97,
                  119,
                  97,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "backing"
              },
              {
                "kind": "account",
                "path": "backing.queue.next_id",
                "account": "backing"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "tokens",
          "type": "u64"
        },
        {
          "name": "minAmount",
          "type": {
            "option": "u64"
          }
        }
      ]
    },
    {
      "name": "requestWithdrawal",
      "discriminator": [
        251,
        85,
        121,
        205,
        56,
        201,
        12,
        177
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "ownerShares",
          "writable": true
        },
        {
          "name": "lockedShares",
          "writable": true
        },
        {
          "name": "request",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  119,
                  105,
                  116,
                  104,
                  100,
                  114,
                  97,
                  119,
                  97,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "vault"
              },
              {
                "kind": "account",
                "path": "vault.queue.next_id",
                "account": "vault"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minAmount",
          "type": {
            "option": "u64"
          }
        }
      ]
    },
    {
      "name": "sellBinaryClaim",
      "discriminator": [
        128,
        59,
        191,
        30,
        122,
        39,
        254,
        114
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "claim",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "unit",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "group",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "binaryMarket"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minProceeds",
          "type": "u64"
        }
      ]
    },
    {
      "name": "sellEventClaim",
      "discriminator": [
        249,
        25,
        103,
        132,
        235,
        102,
        15,
        166
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "claim",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "relations": [
            "claim"
          ]
        },
        {
          "name": "relayer"
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "fill",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  108,
                  108
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "account",
                "path": "market.fills",
                "account": "eventMarket"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true
        },
        {
          "name": "vaultTokens",
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "shares",
          "type": "u64"
        },
        {
          "name": "minProceeds",
          "type": "u64"
        },
        {
          "name": "update",
          "type": {
            "defined": {
              "name": "signedUpdate"
            }
          }
        }
      ]
    },
    {
      "name": "setPause",
      "discriminator": [
        63,
        32,
        154,
        2,
        56,
        103,
        79,
        45
      ],
      "accounts": [
        {
          "name": "guardian",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "settleBinaryMarket",
      "discriminator": [
        41,
        11,
        217,
        247,
        220,
        237,
        98,
        175
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "feed",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "unit",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "group",
          "writable": true
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        },
        {
          "name": "twapUpdate",
          "optional": true
        }
      ],
      "args": []
    },
    {
      "name": "settleEventMarket",
      "discriminator": [
        193,
        38,
        162,
        3,
        237,
        46,
        122,
        18
      ],
      "accounts": [
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "suspendRelayer",
      "discriminator": [
        9,
        247,
        216,
        25,
        20,
        153,
        0,
        45
      ],
      "accounts": [
        {
          "name": "guardian",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "relayer",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "topUpClaimBook",
      "discriminator": [
        99,
        66,
        111,
        53,
        251,
        225,
        255,
        171
      ],
      "accounts": [
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "updateApp",
      "discriminator": [
        126,
        189,
        95,
        214,
        18,
        25,
        42,
        176
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "app"
          ]
        },
        {
          "name": "app",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "settings",
          "type": {
            "defined": {
              "name": "appSettings"
            }
          }
        }
      ]
    },
    {
      "name": "updatePosition",
      "discriminator": [
        102,
        75,
        42,
        126,
        57,
        196,
        156,
        9
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "appAddress",
          "signer": true,
          "optional": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "app",
          "relations": [
            "position"
          ]
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "settings",
          "type": {
            "defined": {
              "name": "positionSettings"
            }
          }
        },
        {
          "name": "approval",
          "type": {
            "option": {
              "defined": {
                "name": "signerApproval"
              }
            }
          }
        }
      ]
    },
    {
      "name": "voidEventMarket",
      "discriminator": [
        74,
        210,
        84,
        99,
        200,
        110,
        96,
        34
      ],
      "accounts": [
        {
          "name": "council",
          "signer": true,
          "relations": [
            "protocol"
          ]
        },
        {
          "name": "protocol",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true
        },
        {
          "name": "app",
          "writable": true,
          "relations": [
            "market"
          ]
        },
        {
          "name": "backing",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  99,
                  107,
                  105,
                  110,
                  103
                ]
              },
              {
                "kind": "account",
                "path": "app"
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "sharedReserve",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  104,
                  97,
                  114,
                  101,
                  100,
                  45,
                  114,
                  101,
                  115,
                  101,
                  114,
                  118,
                  101
                ]
              }
            ]
          }
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "app",
      "discriminator": [
        67,
        135,
        84,
        79,
        153,
        49,
        239,
        169
      ]
    },
    {
      "name": "backing",
      "discriminator": [
        183,
        154,
        102,
        51,
        83,
        11,
        152,
        65
      ]
    },
    {
      "name": "binaryMarket",
      "discriminator": [
        11,
        39,
        215,
        198,
        158,
        79,
        254,
        146
      ]
    },
    {
      "name": "binaryUnit",
      "discriminator": [
        145,
        55,
        208,
        106,
        106,
        140,
        192,
        253
      ]
    },
    {
      "name": "bond",
      "discriminator": [
        224,
        128,
        48,
        251,
        182,
        246,
        111,
        196
      ]
    },
    {
      "name": "category",
      "discriminator": [
        242,
        35,
        245,
        232,
        221,
        227,
        98,
        52
      ]
    },
    {
      "name": "change",
      "discriminator": [
        93,
        222,
        240,
        145,
        239,
        181,
        231,
        51
      ]
    },
    {
      "name": "claim",
      "discriminator": [
        155,
        70,
        22,
        176,
        123,
        215,
        246,
        102
      ]
    },
    {
      "name": "dispute",
      "discriminator": [
        36,
        49,
        241,
        67,
        40,
        36,
        241,
        74
      ]
    },
    {
      "name": "eventMarket",
      "discriminator": [
        247,
        24,
        47,
        173,
        251,
        86,
        156,
        192
      ]
    },
    {
      "name": "feed",
      "discriminator": [
        69,
        191,
        16,
        227,
        132,
        187,
        84,
        227
      ]
    },
    {
      "name": "fill",
      "discriminator": [
        246,
        116,
        142,
        122,
        204,
        199,
        44,
        113
      ]
    },
    {
      "name": "perpMarket",
      "discriminator": [
        10,
        223,
        12,
        44,
        107,
        245,
        55,
        247
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "priceUpdateV2",
      "discriminator": [
        34,
        241,
        35,
        99,
        157,
        126,
        244,
        205
      ]
    },
    {
      "name": "programRegistration",
      "discriminator": [
        38,
        196,
        246,
        13,
        27,
        112,
        77,
        39
      ]
    },
    {
      "name": "protocol",
      "discriminator": [
        45,
        39,
        101,
        43,
        115,
        72,
        131,
        40
      ]
    },
    {
      "name": "relayer",
      "discriminator": [
        168,
        116,
        52,
        174,
        161,
        196,
        71,
        218
      ]
    },
    {
      "name": "resolver",
      "discriminator": [
        108,
        125,
        211,
        206,
        52,
        124,
        132,
        79
      ]
    },
    {
      "name": "riskGroup",
      "discriminator": [
        85,
        178,
        205,
        228,
        44,
        226,
        195,
        19
      ]
    },
    {
      "name": "sharedReserve",
      "discriminator": [
        176,
        135,
        143,
        109,
        223,
        147,
        25,
        159
      ]
    },
    {
      "name": "twapUpdate",
      "discriminator": [
        104,
        192,
        188,
        72,
        246,
        166,
        12,
        81
      ]
    },
    {
      "name": "vault",
      "discriminator": [
        211,
        8,
        232,
        43,
        2,
        152,
        117,
        119
      ]
    },
    {
      "name": "venue",
      "discriminator": [
        8,
        155,
        85,
        226,
        234,
        173,
        42,
        242
      ]
    },
    {
      "name": "withdrawalRequest",
      "discriminator": [
        242,
        88,
        147,
        173,
        182,
        62,
        229,
        193
      ]
    }
  ],
  "events": [
    {
      "name": "appFeesCollected",
      "discriminator": [
        80,
        140,
        153,
        106,
        75,
        141,
        29,
        70
      ]
    },
    {
      "name": "appRegistered",
      "discriminator": [
        99,
        12,
        19,
        34,
        85,
        60,
        170,
        229
      ]
    },
    {
      "name": "appUpdated",
      "discriminator": [
        229,
        47,
        16,
        19,
        175,
        35,
        83,
        106
      ]
    },
    {
      "name": "bondCut",
      "discriminator": [
        129,
        46,
        68,
        15,
        2,
        7,
        118,
        230
      ]
    },
    {
      "name": "bondPosted",
      "discriminator": [
        39,
        196,
        2,
        142,
        202,
        74,
        107,
        205
      ]
    },
    {
      "name": "bookToppedUp",
      "discriminator": [
        139,
        47,
        151,
        83,
        88,
        245,
        146,
        193
      ]
    },
    {
      "name": "changeCancelled",
      "discriminator": [
        139,
        179,
        97,
        81,
        214,
        21,
        119,
        93
      ]
    },
    {
      "name": "changeExecuted",
      "discriminator": [
        50,
        115,
        8,
        12,
        139,
        8,
        191,
        26
      ]
    },
    {
      "name": "changeQueued",
      "discriminator": [
        232,
        143,
        80,
        230,
        125,
        117,
        169,
        213
      ]
    },
    {
      "name": "claimBound",
      "discriminator": [
        7,
        83,
        104,
        159,
        102,
        134,
        234,
        218
      ]
    },
    {
      "name": "claimRedeemed",
      "discriminator": [
        217,
        158,
        193,
        46,
        237,
        205,
        207,
        217
      ]
    },
    {
      "name": "claimSold",
      "discriminator": [
        204,
        81,
        156,
        170,
        171,
        111,
        145,
        20
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "disputeDecided",
      "discriminator": [
        178,
        61,
        187,
        30,
        188,
        104,
        151,
        97
      ]
    },
    {
      "name": "fallbackWindowPosted",
      "discriminator": [
        10,
        135,
        15,
        180,
        119,
        112,
        197,
        106
      ]
    },
    {
      "name": "marketCreated",
      "discriminator": [
        88,
        184,
        130,
        231,
        226,
        84,
        6,
        58
      ]
    },
    {
      "name": "marketMarked",
      "discriminator": [
        174,
        227,
        163,
        233,
        42,
        77,
        37,
        188
      ]
    },
    {
      "name": "marketSettled",
      "discriminator": [
        237,
        212,
        22,
        175,
        201,
        117,
        215,
        99
      ]
    },
    {
      "name": "marketVoided",
      "discriminator": [
        217,
        12,
        138,
        39,
        108,
        75,
        89,
        26
      ]
    },
    {
      "name": "markoutRecorded",
      "discriminator": [
        83,
        192,
        192,
        153,
        44,
        182,
        237,
        219
      ]
    },
    {
      "name": "pauseSet",
      "discriminator": [
        175,
        57,
        198,
        136,
        192,
        66,
        204,
        73
      ]
    },
    {
      "name": "positionBound",
      "discriminator": [
        72,
        28,
        102,
        83,
        49,
        51,
        222,
        58
      ]
    },
    {
      "name": "positionCapped",
      "discriminator": [
        108,
        101,
        89,
        167,
        188,
        22,
        183,
        247
      ]
    },
    {
      "name": "positionChanged",
      "discriminator": [
        185,
        99,
        23,
        242,
        206,
        25,
        115,
        41
      ]
    },
    {
      "name": "positionClosed",
      "discriminator": [
        157,
        163,
        227,
        228,
        13,
        97,
        138,
        121
      ]
    },
    {
      "name": "positionLiquidated",
      "discriminator": [
        40,
        107,
        90,
        214,
        96,
        30,
        61,
        128
      ]
    },
    {
      "name": "positionRenewed",
      "discriminator": [
        165,
        184,
        20,
        253,
        132,
        195,
        41,
        200
      ]
    },
    {
      "name": "protocolFeesCollected",
      "discriminator": [
        165,
        34,
        125,
        155,
        15,
        86,
        99,
        191
      ]
    },
    {
      "name": "protocolInitialized",
      "discriminator": [
        173,
        122,
        168,
        254,
        9,
        118,
        76,
        132
      ]
    },
    {
      "name": "relayerSuspended",
      "discriminator": [
        145,
        239,
        51,
        120,
        83,
        187,
        80,
        221
      ]
    },
    {
      "name": "resultDisputed",
      "discriminator": [
        13,
        11,
        195,
        28,
        30,
        193,
        133,
        84
      ]
    },
    {
      "name": "resultPosted",
      "discriminator": [
        82,
        92,
        231,
        184,
        57,
        147,
        106,
        5
      ]
    },
    {
      "name": "tagsAdded",
      "discriminator": [
        245,
        35,
        210,
        92,
        60,
        88,
        142,
        178
      ]
    },
    {
      "name": "typicalDailyMovePublished",
      "discriminator": [
        9,
        103,
        196,
        46,
        153,
        230,
        176,
        162
      ]
    },
    {
      "name": "venueChangePosted",
      "discriminator": [
        115,
        79,
        253,
        195,
        56,
        52,
        54,
        42
      ]
    },
    {
      "name": "volatilityPublished",
      "discriminator": [
        85,
        90,
        160,
        241,
        163,
        81,
        147,
        145
      ]
    },
    {
      "name": "withdrawalCancelled",
      "discriminator": [
        119,
        175,
        207,
        80,
        186,
        237,
        229,
        9
      ]
    },
    {
      "name": "withdrawalPaid",
      "discriminator": [
        8,
        50,
        221,
        38,
        250,
        161,
        167,
        124
      ]
    },
    {
      "name": "withdrawalRequested",
      "discriminator": [
        75,
        207,
        21,
        12,
        160,
        102,
        150,
        55
      ]
    },
    {
      "name": "withdrawalSkipped",
      "discriminator": [
        13,
        125,
        21,
        99,
        106,
        139,
        164,
        74
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "capacityExceeded",
      "msg": "The trade or renewal would break an app, market, feed, tag or vault cap"
    },
    {
      "code": 6001,
      "name": "reduceOnly",
      "msg": "The market only accepts closes and sales"
    },
    {
      "code": 6002,
      "name": "marketClosed",
      "msg": "The feed is outside its trading hours, or the event market's trading has closed"
    },
    {
      "code": 6003,
      "name": "tradingCutoff",
      "msg": "Binds and sells on a binary stop 5 minutes before expiry"
    },
    {
      "code": 6004,
      "name": "paused",
      "msg": "The emergency pause is on and the trade adds risk"
    },
    {
      "code": 6005,
      "name": "staleOracle",
      "msg": "No valid, fully verified Pyth price at least as new as the last one used for the feed"
    },
    {
      "code": 6006,
      "name": "sourceStale",
      "msg": "No valid relayer update for the market within its age, forward rule and move limit, or no first price yet"
    },
    {
      "code": 6007,
      "name": "depthTooThin",
      "msg": "Either side of the primary venue's book is thinner than the set depth"
    },
    {
      "code": 6008,
      "name": "leverageTooHigh",
      "msg": "Leverage is above the market's max leverage"
    },
    {
      "code": 6009,
      "name": "belowMinCollateral",
      "msg": "Collateral is below the minimum"
    },
    {
      "code": 6010,
      "name": "tailRiskLimit",
      "msg": "The claim book would fail its tail-risk bound, the market fails the per-market check, or the drift rule has stopped new claims"
    },
    {
      "code": 6011,
      "name": "expiryTooSoon",
      "msg": "A binary's expiry is less than 15 minutes after creation"
    },
    {
      "code": 6012,
      "name": "expiryOutsideHours",
      "msg": "A binary's expiry falls outside the feed's trading hours"
    },
    {
      "code": 6013,
      "name": "maxMoveTooHigh",
      "msg": "A perp's max move is above the feed's max move limit"
    },
    {
      "code": 6014,
      "name": "feedNotApproved",
      "msg": "The feed isn't in the registry"
    },
    {
      "code": 6015,
      "name": "eventNotApproved",
      "msg": "The venue or category isn't approved, or the listing failed the listing check"
    },
    {
      "code": 6016,
      "name": "slippageExceeded",
      "msg": "The fill moved past the allowed slippage"
    },
    {
      "code": 6017,
      "name": "quoteExpired",
      "msg": "The authorization or signed close expired before it was used"
    },
    {
      "code": 6018,
      "name": "notOwner",
      "msg": "The wallet doesn't own the cover or the withdrawal request"
    },
    {
      "code": 6019,
      "name": "notProfitable",
      "msg": "The position's profit doesn't cover its renewal costs"
    },
    {
      "code": 6020,
      "name": "withdrawalNotReady",
      "msg": "The withdrawal's wait isn't over or the queue hasn't reached it"
    },
    {
      "code": 6021,
      "name": "insufficientFunds",
      "msg": "The wallet lacks the USDC for collateral and fees"
    },
    {
      "code": 6022,
      "name": "unauthorized",
      "msg": "The authorization or signed close is missing, invalid or already used"
    },
    {
      "code": 6023,
      "name": "programAlreadyRegistered",
      "msg": "Another app already has this program id"
    },
    {
      "code": 6024,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow or division by zero"
    },
    {
      "code": 6025,
      "name": "invalidAccount",
      "msg": "An account doesn't match the one the instruction needs"
    },
    {
      "code": 6026,
      "name": "invalidAmount",
      "msg": "An amount or value is zero, out of range or more than the cover or account holds"
    },
    {
      "code": 6027,
      "name": "changeNotReady",
      "msg": "The queued change's delay isn't over"
    },
    {
      "code": 6028,
      "name": "notTriggered",
      "msg": "The keeper job has nothing to do: its trigger hasn't been reached or nothing can move"
    },
    {
      "code": 6029,
      "name": "notSettled",
      "msg": "The market hasn't settled or been voided yet"
    },
    {
      "code": 6030,
      "name": "wrongPhase",
      "msg": "The market's result or settlement isn't at the step this needs"
    }
  ],
  "types": [
    {
      "name": "adjustment",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "add",
            "fields": [
              "u64"
            ]
          },
          {
            "name": "remove",
            "fields": [
              "u64"
            ]
          }
        ]
      }
    },
    {
      "name": "app",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "authorization",
            "type": {
              "defined": {
                "name": "appAuthorization"
              }
            }
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "feeBps",
            "type": "u64"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "reduceOnly",
            "type": "bool"
          },
          {
            "name": "backed",
            "type": "bool"
          },
          {
            "name": "ledger",
            "type": {
              "defined": {
                "name": "appLedger"
              }
            }
          },
          {
            "name": "capacity",
            "type": {
              "defined": {
                "name": "appCapacity"
              }
            }
          },
          {
            "name": "flow",
            "type": {
              "defined": {
                "name": "flowScore"
              }
            }
          },
          {
            "name": "feesOwed",
            "type": "u64"
          },
          {
            "name": "markets",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "appAuthorization",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "signer",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "program",
            "fields": [
              "pubkey"
            ]
          }
        ]
      }
    },
    {
      "name": "appCapacity",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "capacityUsed",
            "type": "u128"
          },
          {
            "name": "backingUsed",
            "type": "u128"
          },
          {
            "name": "lpAllocation",
            "type": "u128"
          },
          {
            "name": "weightedCapacity",
            "type": "u128"
          },
          {
            "name": "startingCapacityUsed",
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "appFeesCollected",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "appLedger",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "backing",
            "type": "u128"
          },
          {
            "name": "feeReserve",
            "type": "u128"
          },
          {
            "name": "backingCovered",
            "type": "u128"
          },
          {
            "name": "feeReserveCovered",
            "type": "u128"
          },
          {
            "name": "lpCovered",
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "appRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "signer",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "program",
            "type": {
              "option": "pubkey"
            }
          }
        ]
      }
    },
    {
      "name": "appSettings",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "name",
            "type": {
              "option": "string"
            }
          },
          {
            "name": "feeBps",
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "signer",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "paused",
            "type": {
              "option": "bool"
            }
          }
        ]
      }
    },
    {
      "name": "appUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "feeBps",
            "type": "u64"
          },
          {
            "name": "paused",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "assetClass",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "crypto"
          },
          {
            "name": "metals"
          },
          {
            "name": "fx"
          },
          {
            "name": "equities"
          }
        ]
      }
    },
    {
      "name": "backing",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "lockedTokens",
            "type": "pubkey"
          },
          {
            "name": "marks",
            "type": {
              "defined": {
                "name": "markTotals"
              }
            }
          },
          {
            "name": "queue",
            "type": {
              "defined": {
                "name": "withdrawalQueue"
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "bidAsk",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bid",
            "type": "u64"
          },
          {
            "name": "ask",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "binaryMarket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u64"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "unit",
            "type": "pubkey"
          },
          {
            "name": "strike",
            "type": "u64"
          },
          {
            "name": "direction",
            "type": {
              "defined": {
                "name": "direction"
              }
            }
          },
          {
            "name": "expiresAt",
            "type": "i64"
          },
          {
            "name": "claims",
            "type": {
              "defined": {
                "name": "claimTotals"
              }
            }
          },
          {
            "name": "risk",
            "type": {
              "defined": {
                "name": "claimRisk"
              }
            }
          },
          {
            "name": "capacity",
            "type": {
              "defined": {
                "name": "marketCapacity"
              }
            }
          },
          {
            "name": "startingCapacity",
            "type": "bool"
          },
          {
            "name": "mark",
            "type": {
              "defined": {
                "name": "mark"
              }
            }
          },
          {
            "name": "fallback",
            "type": {
              "option": {
                "defined": {
                  "name": "fallbackWindow"
                }
              }
            }
          },
          {
            "name": "resolution",
            "type": {
              "option": {
                "defined": {
                  "name": "resolution"
                }
              }
            }
          },
          {
            "name": "fills",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "binaryUnit",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "expiresAt",
            "type": "i64"
          },
          {
            "name": "assetClass",
            "type": {
              "defined": {
                "name": "assetClass"
              }
            }
          },
          {
            "name": "strikes",
            "type": {
              "vec": {
                "defined": {
                  "name": "strikeClaims"
                }
              }
            }
          },
          {
            "name": "markets",
            "type": "u32"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "pricedAt",
            "type": "i64"
          },
          {
            "name": "volatility",
            "type": "u64"
          },
          {
            "name": "mean",
            "type": "u128"
          },
          {
            "name": "variance",
            "type": "u128"
          },
          {
            "name": "deviation",
            "type": "u128"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "bindApproval",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "autoRenew",
            "type": "bool"
          },
          {
            "name": "expiresAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "bond",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "bondRole"
              }
            }
          },
          {
            "name": "key",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "cut",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "bondCut",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": "pubkey"
          },
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "bondRole"
              }
            }
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "to",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "bondPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": "pubkey"
          },
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "bondRole"
              }
            }
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "total",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "bondRole",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "relayer"
          },
          {
            "name": "resolver"
          }
        ]
      }
    },
    {
      "name": "bookToppedUp",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "sharedReserve",
            "type": "u64"
          },
          {
            "name": "lock",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "category",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "change",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "action",
            "type": {
              "defined": {
                "name": "changeAction"
              }
            }
          },
          {
            "name": "queuedAt",
            "type": "i64"
          },
          {
            "name": "readyAt",
            "type": "i64"
          },
          {
            "name": "cancellable",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "changeAction",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "setAdmin",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "setGuardian",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "setCouncil",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "setListingSigner",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "setVolatilityPublisher",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "listFeed",
            "fields": [
              {
                "defined": {
                  "name": "feedListing"
                }
              }
            ]
          },
          {
            "name": "updateFeed",
            "fields": [
              {
                "defined": {
                  "name": "feedUpdate"
                }
              }
            ]
          },
          {
            "name": "setVenue",
            "fields": [
              {
                "name": "name",
                "type": "string"
              },
              {
                "name": "approved",
                "type": "bool"
              }
            ]
          },
          {
            "name": "setCategory",
            "fields": [
              {
                "name": "name",
                "type": "string"
              },
              {
                "name": "approved",
                "type": "bool"
              }
            ]
          },
          {
            "name": "approveRelayer",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "removeRelayer",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "approveResolver",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "removeResolver",
            "fields": [
              "pubkey"
            ]
          },
          {
            "name": "upgradeProgram",
            "fields": [
              {
                "name": "buffer",
                "type": "pubkey"
              }
            ]
          }
        ]
      }
    },
    {
      "name": "changeCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "change",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "changeExecuted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "change",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "changeQueued",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "change",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "readyAt",
            "type": "i64"
          },
          {
            "name": "cancellable",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "claim",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "cost",
            "type": "u64"
          },
          {
            "name": "openedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "claimBound",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "claim",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "cost",
            "type": "u64"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "fill",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimOrder",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "maxCost",
            "type": "u64"
          },
          {
            "name": "nonce",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimRedeemed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "claim",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "haircut",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimRisk",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mean",
            "type": "u64"
          },
          {
            "name": "covariance",
            "type": "i128"
          },
          {
            "name": "contribution",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "claimSold",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "claim",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "proceeds",
            "type": "u64"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "toOwner",
            "type": "u64"
          },
          {
            "name": "sharesLeft",
            "type": "u64"
          },
          {
            "name": "fill",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "claimTotals",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "yesShares",
            "type": "u64"
          },
          {
            "name": "noShares",
            "type": "u64"
          },
          {
            "name": "premiums",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "closure",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "start",
            "type": "i64"
          },
          {
            "name": "end",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "shares",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "direction",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "above"
          },
          {
            "name": "below"
          }
        ]
      }
    },
    {
      "name": "dispute",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "disputer",
            "type": "pubkey"
          },
          {
            "name": "resolver",
            "type": "pubkey"
          },
          {
            "name": "posted",
            "type": {
              "defined": {
                "name": "eventResult"
              }
            }
          },
          {
            "name": "bond",
            "type": "u64"
          },
          {
            "name": "openedAt",
            "type": "i64"
          },
          {
            "name": "decision",
            "type": {
              "option": {
                "defined": {
                  "name": "disputeDecision"
                }
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "disputeDecided",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "upheld",
            "type": "bool"
          },
          {
            "name": "result",
            "type": {
              "defined": {
                "name": "eventResult"
              }
            }
          }
        ]
      }
    },
    {
      "name": "disputeDecision",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "upheld",
            "type": "bool"
          },
          {
            "name": "result",
            "type": {
              "defined": {
                "name": "eventResult"
              }
            }
          },
          {
            "name": "decidedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "eventMarket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u64"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "venue",
            "type": "pubkey"
          },
          {
            "name": "venueMarket",
            "type": "string"
          },
          {
            "name": "category",
            "type": "pubkey"
          },
          {
            "name": "venueClosesAt",
            "type": "i64"
          },
          {
            "name": "closesAt",
            "type": "i64"
          },
          {
            "name": "tags",
            "type": {
              "vec": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          },
          {
            "name": "group",
            "type": {
              "defined": {
                "name": "groupKey"
              }
            }
          },
          {
            "name": "venueChanged",
            "type": "bool"
          },
          {
            "name": "relay",
            "type": {
              "defined": {
                "name": "relayState"
              }
            }
          },
          {
            "name": "claims",
            "type": {
              "defined": {
                "name": "claimTotals"
              }
            }
          },
          {
            "name": "risk",
            "type": {
              "defined": {
                "name": "claimRisk"
              }
            }
          },
          {
            "name": "variance",
            "type": "u128"
          },
          {
            "name": "deviation",
            "type": "u64"
          },
          {
            "name": "capacity",
            "type": {
              "defined": {
                "name": "marketCapacity"
              }
            }
          },
          {
            "name": "mark",
            "type": {
              "defined": {
                "name": "mark"
              }
            }
          },
          {
            "name": "phase",
            "type": {
              "defined": {
                "name": "eventPhase"
              }
            }
          },
          {
            "name": "posted",
            "type": {
              "option": {
                "defined": {
                  "name": "postedResult"
                }
              }
            }
          },
          {
            "name": "resolution",
            "type": {
              "option": {
                "defined": {
                  "name": "resolution"
                }
              }
            }
          },
          {
            "name": "fills",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "eventPhase",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "listed"
          },
          {
            "name": "posted"
          },
          {
            "name": "disputed"
          },
          {
            "name": "settled"
          },
          {
            "name": "void"
          }
        ]
      }
    },
    {
      "name": "eventResult",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "resolved",
            "fields": [
              {
                "name": "yesFraction",
                "type": "u64"
              }
            ]
          },
          {
            "name": "void"
          }
        ]
      }
    },
    {
      "name": "fallbackWindow",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "k",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "challengeEndsAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "fallbackWindowPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "k",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "challengeEndsAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "feed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pythFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "assetClass",
            "type": {
              "defined": {
                "name": "assetClass"
              }
            }
          },
          {
            "name": "tier",
            "type": {
              "defined": {
                "name": "tier"
              }
            }
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "schedule",
            "type": {
              "defined": {
                "name": "tradingSchedule"
              }
            }
          },
          {
            "name": "typicalDailyMoveBps",
            "type": "u64"
          },
          {
            "name": "typicalDailyMoveAt",
            "type": "i64"
          },
          {
            "name": "feedNetCapBps",
            "type": "u64"
          },
          {
            "name": "volatility",
            "type": {
              "defined": {
                "name": "volatility"
              }
            }
          },
          {
            "name": "lastPublishTime",
            "type": "i64"
          },
          {
            "name": "netting",
            "type": {
              "defined": {
                "name": "feedNetting"
              }
            }
          },
          {
            "name": "netWorstCase",
            "type": "u64"
          },
          {
            "name": "longSize",
            "type": "u64"
          },
          {
            "name": "shortSize",
            "type": "u64"
          },
          {
            "name": "binaryLpAllocation",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "feedListing",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pythFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "assetClass",
            "type": {
              "defined": {
                "name": "assetClass"
              }
            }
          },
          {
            "name": "tier",
            "type": {
              "defined": {
                "name": "tier"
              }
            }
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "schedule",
            "type": {
              "defined": {
                "name": "tradingSchedule"
              }
            }
          },
          {
            "name": "typicalDailyMoveBps",
            "type": "u64"
          },
          {
            "name": "feedNetCapBps",
            "type": "u64"
          },
          {
            "name": "volatility",
            "type": "u64"
          },
          {
            "name": "volatilityLowest",
            "type": "u64"
          },
          {
            "name": "volatilityHighest",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "feedNetting",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "longQuantity",
            "type": "u128"
          },
          {
            "name": "shortQuantity",
            "type": "u128"
          },
          {
            "name": "lowestLongEntry",
            "type": "u128"
          },
          {
            "name": "highestShortEntry",
            "type": "u128"
          },
          {
            "name": "longReserves",
            "type": "u128"
          },
          {
            "name": "shortReserves",
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "feedUpdate",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pythFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "tier",
            "type": {
              "defined": {
                "name": "tier"
              }
            }
          },
          {
            "name": "schedule",
            "type": {
              "defined": {
                "name": "tradingSchedule"
              }
            }
          },
          {
            "name": "feedNetCapBps",
            "type": "u64"
          },
          {
            "name": "volatilityLowest",
            "type": "u64"
          },
          {
            "name": "volatilityHighest",
            "type": "u64"
          },
          {
            "name": "approved",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "fill",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u64"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "tradeSide"
              }
            }
          },
          {
            "name": "priceTime",
            "type": "i64"
          },
          {
            "name": "feeBps",
            "type": "u64"
          },
          {
            "name": "terms",
            "type": {
              "defined": {
                "name": "fillTerms"
              }
            }
          },
          {
            "name": "markouts",
            "type": {
              "array": [
                {
                  "option": {
                    "defined": {
                      "name": "markout"
                    }
                  }
                },
                3
              ]
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "fillTerms",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "perp",
            "fields": [
              {
                "name": "price",
                "type": "u64"
              },
              {
                "name": "quantity",
                "type": "u128"
              },
              {
                "name": "size",
                "type": "u64"
              }
            ]
          },
          {
            "name": "binary",
            "fields": [
              {
                "name": "outcome",
                "type": {
                  "defined": {
                    "name": "outcome"
                  }
                }
              },
              {
                "name": "fairValue",
                "type": "u64"
              },
              {
                "name": "volatility",
                "type": "u64"
              },
              {
                "name": "shares",
                "type": "u64"
              },
              {
                "name": "base",
                "type": "u64"
              }
            ]
          },
          {
            "name": "event",
            "fields": [
              {
                "name": "outcome",
                "type": {
                  "defined": {
                    "name": "outcome"
                  }
                }
              },
              {
                "name": "update",
                "type": {
                  "defined": {
                    "name": "bidAsk"
                  }
                }
              },
              {
                "name": "shares",
                "type": "u64"
              },
              {
                "name": "base",
                "type": "u64"
              }
            ]
          }
        ]
      }
    },
    {
      "name": "flowScore",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "firstFillAt",
            "type": "i64"
          },
          {
            "name": "fills",
            "type": "u64"
          },
          {
            "name": "termSum",
            "type": "i128"
          },
          {
            "name": "terms",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "groupKey",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "assetClass",
            "fields": [
              {
                "defined": {
                  "name": "assetClass"
                }
              }
            ]
          },
          {
            "name": "tag",
            "fields": [
              {
                "array": [
                  "u8",
                  32
                ]
              }
            ]
          }
        ]
      }
    },
    {
      "name": "listing",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "venue",
            "type": "string"
          },
          {
            "name": "venueMarket",
            "type": "string"
          },
          {
            "name": "category",
            "type": "string"
          },
          {
            "name": "venueClosesAt",
            "type": "i64"
          },
          {
            "name": "closesAt",
            "type": "i64"
          },
          {
            "name": "tags",
            "type": {
              "vec": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          },
          {
            "name": "assetClass",
            "type": {
              "option": {
                "defined": {
                  "name": "assetClass"
                }
              }
            }
          },
          {
            "name": "expiresAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "mark",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "markedAt",
            "type": "i64"
          },
          {
            "name": "stale",
            "type": "bool"
          },
          {
            "name": "lps",
            "type": {
              "defined": {
                "name": "markValues"
              }
            }
          },
          {
            "name": "backers",
            "type": {
              "defined": {
                "name": "markValues"
              }
            }
          }
        ]
      }
    },
    {
      "name": "markTotals",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "withdraw",
            "type": "i64"
          },
          {
            "name": "deposit",
            "type": "i64"
          },
          {
            "name": "windows",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "markWindow"
                  }
                },
                16
              ]
            }
          }
        ]
      }
    },
    {
      "name": "markValues",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "value",
            "type": "i64"
          },
          {
            "name": "withdraw",
            "type": "i64"
          },
          {
            "name": "deposit",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "markWindow",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "start",
            "type": "i64"
          },
          {
            "name": "withdrawGap",
            "type": "i64"
          },
          {
            "name": "depositGap",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "marketCapacity",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "capacityUsed",
            "type": "u64"
          },
          {
            "name": "backingUsed",
            "type": "u64"
          },
          {
            "name": "lpAllocation",
            "type": "u64"
          },
          {
            "name": "ratio",
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "marketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "kind",
            "type": {
              "defined": {
                "name": "marketKind"
              }
            }
          }
        ]
      }
    },
    {
      "name": "marketKind",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "perp"
          },
          {
            "name": "binary"
          },
          {
            "name": "event"
          }
        ]
      }
    },
    {
      "name": "marketMarked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "stale",
            "type": "bool"
          },
          {
            "name": "lpValue",
            "type": "i64"
          },
          {
            "name": "backerValue",
            "type": "i64"
          },
          {
            "name": "shareOfLock",
            "type": {
              "option": "u64"
            }
          }
        ]
      }
    },
    {
      "name": "marketSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "yesFraction",
            "type": "u64"
          },
          {
            "name": "haircut",
            "type": "u64"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "settlementPrice",
            "type": {
              "option": "i64"
            }
          }
        ]
      }
    },
    {
      "name": "marketVoided",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "refunds",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "markout",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "updateTime",
            "type": "i64"
          },
          {
            "name": "value",
            "type": "i128"
          }
        ]
      }
    },
    {
      "name": "markoutRecorded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "fill",
            "type": "pubkey"
          },
          {
            "name": "horizon",
            "type": "i64"
          },
          {
            "name": "updateTime",
            "type": "i64"
          },
          {
            "name": "markout",
            "type": "i128"
          }
        ]
      }
    },
    {
      "name": "outcome",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "pauseSet",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "paused",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "perpMarket",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u64"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "maxLeverage",
            "type": "u64"
          },
          {
            "name": "maxMoveBps",
            "type": "u64"
          },
          {
            "name": "longs",
            "type": {
              "defined": {
                "name": "perpSide"
              }
            }
          },
          {
            "name": "shorts",
            "type": {
              "defined": {
                "name": "perpSide"
              }
            }
          },
          {
            "name": "capacity",
            "type": {
              "defined": {
                "name": "marketCapacity"
              }
            }
          },
          {
            "name": "mark",
            "type": {
              "defined": {
                "name": "mark"
              }
            }
          },
          {
            "name": "fills",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "perpOrder",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "side"
              }
            }
          },
          {
            "name": "size",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "slippageBps",
            "type": "u64"
          },
          {
            "name": "autoRenew",
            "type": "bool"
          },
          {
            "name": "nonce",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "perpSide",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "positions",
            "type": "u32"
          },
          {
            "name": "size",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "quantity",
            "type": "u128"
          },
          {
            "name": "quantityEntry",
            "type": "u128"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "reserveIndex",
            "type": "u128"
          }
        ]
      }
    },
    {
      "name": "position",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "side"
              }
            }
          },
          {
            "name": "size",
            "type": "u64"
          },
          {
            "name": "quantity",
            "type": "u128"
          },
          {
            "name": "entryPrice",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "capPrice",
            "type": "u64"
          },
          {
            "name": "maxMoveBps",
            "type": "u64"
          },
          {
            "name": "storedIndex",
            "type": "u128"
          },
          {
            "name": "autoRenew",
            "type": "bool"
          },
          {
            "name": "appCanClose",
            "type": "bool"
          },
          {
            "name": "nextNonce",
            "type": "u64"
          },
          {
            "name": "openedAt",
            "type": "i64"
          },
          {
            "name": "openFeesPaid",
            "type": "u64"
          },
          {
            "name": "borrowFeesPaid",
            "type": "u64"
          },
          {
            "name": "ratio",
            "type": "u128"
          },
          {
            "name": "startingCapacity",
            "type": "bool"
          },
          {
            "name": "escrowBump",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "positionBound",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": {
              "defined": {
                "name": "side"
              }
            }
          },
          {
            "name": "size",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "entryPrice",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "capPrice",
            "type": "u64"
          },
          {
            "name": "autoRenew",
            "type": "bool"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "fill",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionCapped",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "keeper",
            "type": "pubkey"
          },
          {
            "name": "exitPrice",
            "type": "u64"
          },
          {
            "name": "profit",
            "type": "u64"
          },
          {
            "name": "borrowFees",
            "type": "u64"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "reward",
            "type": "u64"
          },
          {
            "name": "toOwner",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "autoRenew",
            "type": "bool"
          },
          {
            "name": "appCanClose",
            "type": "bool"
          },
          {
            "name": "borrowFees",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "byApp",
            "type": "bool"
          },
          {
            "name": "sizeClosed",
            "type": "u64"
          },
          {
            "name": "exitPrice",
            "type": "u64"
          },
          {
            "name": "pnl",
            "type": "i64"
          },
          {
            "name": "borrowFees",
            "type": "u64"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "toOwner",
            "type": "u64"
          },
          {
            "name": "sizeLeft",
            "type": "u64"
          },
          {
            "name": "fill",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionLiquidated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "liquidator",
            "type": "pubkey"
          },
          {
            "name": "exitPrice",
            "type": "u64"
          },
          {
            "name": "pnl",
            "type": "i64"
          },
          {
            "name": "borrowFees",
            "type": "u64"
          },
          {
            "name": "liquidationFee",
            "type": "u64"
          },
          {
            "name": "shortfall",
            "type": "u64"
          },
          {
            "name": "toOwner",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionRenewed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "keeper",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "entryPrice",
            "type": "u64"
          },
          {
            "name": "size",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "u64"
          },
          {
            "name": "reserve",
            "type": "u64"
          },
          {
            "name": "capPrice",
            "type": "u64"
          },
          {
            "name": "profit",
            "type": "u64"
          },
          {
            "name": "calderFee",
            "type": "u64"
          },
          {
            "name": "appFee",
            "type": "u64"
          },
          {
            "name": "borrowFees",
            "type": "u64"
          },
          {
            "name": "reward",
            "type": "u64"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionSettings",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "appCanClose",
            "type": {
              "option": "bool"
            }
          },
          {
            "name": "autoRenew",
            "type": {
              "option": "bool"
            }
          }
        ]
      }
    },
    {
      "name": "postedResult",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "result",
            "type": {
              "defined": {
                "name": "eventResult"
              }
            }
          },
          {
            "name": "postedAt",
            "type": "i64"
          },
          {
            "name": "poster",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "priceFeedMessage",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "docs": [
              "The timestamp of this price update in seconds"
            ],
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "The timestamp of the previous price update. This field is intended to allow users to",
              "identify the single unique price update for any moment in time:",
              "for any time t, the unique update is the one such that prev_publish_time < t <= publish_time.",
              "",
              "Note that there may not be such an update while we are migrating to the new message-sending logic,",
              "as some price updates on pythnet may not be sent to other chains (because the message-sending",
              "logic may not have triggered). We can solve this problem by making the message-sending mandatory",
              "(which we can do once publishers have migrated over).",
              "",
              "Additionally, this field may be equal to publish_time if the message is sent on a slot where",
              "where the aggregation was unsuccesful. This problem will go away once all publishers have",
              "migrated over to a recent version of pyth-agent."
            ],
            "type": "i64"
          },
          {
            "name": "emaPrice",
            "type": "i64"
          },
          {
            "name": "emaConf",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceUpdateV2",
      "docs": [
        "A price update account. This account is used by the Pyth Receiver program to store a verified price update from a Pyth price feed.",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different price update.",
        "- `verification_level`: The [`VerificationLevel`] of this price update. This represents how many Wormhole guardian signatures have been verified for this price update.",
        "- `price_message`: The actual price update.",
        "- `posted_slot`: The slot at which this price update was posted."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "verificationLevel",
            "type": {
              "defined": {
                "name": "verificationLevel"
              }
            }
          },
          {
            "name": "priceMessage",
            "type": {
              "defined": {
                "name": "priceFeedMessage"
              }
            }
          },
          {
            "name": "postedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "programRegistration",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "program",
            "type": "pubkey"
          },
          {
            "name": "app",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "protocol",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "type": "pubkey"
          },
          {
            "name": "council",
            "type": "pubkey"
          },
          {
            "name": "listingSigner",
            "type": "pubkey"
          },
          {
            "name": "volatilityPublisher",
            "type": "pubkey"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "cancelledGuardian",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "changes",
            "type": "u64"
          },
          {
            "name": "apps",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "protocolFeesCollected",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "to",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "protocolInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "type": "pubkey"
          },
          {
            "name": "council",
            "type": "pubkey"
          },
          {
            "name": "listingSigner",
            "type": "pubkey"
          },
          {
            "name": "volatilityPublisher",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "protocolRoles",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "type": "pubkey"
          },
          {
            "name": "council",
            "type": "pubkey"
          },
          {
            "name": "listingSigner",
            "type": "pubkey"
          },
          {
            "name": "volatilityPublisher",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "relayState",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "reference",
            "type": {
              "option": {
                "defined": {
                  "name": "bidAsk"
                }
              }
            }
          },
          {
            "name": "readAt",
            "type": {
              "option": "i64"
            }
          },
          {
            "name": "bound",
            "type": {
              "option": {
                "defined": {
                  "name": "bidAsk"
                }
              }
            }
          },
          {
            "name": "candidate",
            "type": {
              "option": {
                "defined": {
                  "name": "relayerUpdate"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "relayer",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": "pubkey"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "suspended",
            "type": "bool"
          },
          {
            "name": "suspendedAt",
            "type": {
              "option": "i64"
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "relayerSuspended",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "relayerUpdate",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "bid",
            "type": "u64"
          },
          {
            "name": "ask",
            "type": "u64"
          },
          {
            "name": "bidDepth",
            "type": "u64"
          },
          {
            "name": "askDepth",
            "type": "u64"
          },
          {
            "name": "readAt",
            "type": "i64"
          },
          {
            "name": "key",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "resolution",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "yesFraction",
            "type": "u64"
          },
          {
            "name": "haircut",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "resolver",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": "pubkey"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "resultDisputed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "disputer",
            "type": "pubkey"
          },
          {
            "name": "bond",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "resultPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "poster",
            "type": "pubkey"
          },
          {
            "name": "result",
            "type": {
              "defined": {
                "name": "eventResult"
              }
            }
          },
          {
            "name": "byCouncil",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "riskGroup",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "key",
            "type": {
              "defined": {
                "name": "groupKey"
              }
            }
          },
          {
            "name": "deviation",
            "type": "u128"
          },
          {
            "name": "units",
            "type": "u32"
          },
          {
            "name": "mergedInto",
            "type": {
              "option": {
                "defined": {
                  "name": "groupKey"
                }
              }
            }
          },
          {
            "name": "lpAllocation",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "session",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "start",
            "type": "u16"
          },
          {
            "name": "end",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "sharedReserve",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "premiumsHeld",
            "type": "u64"
          },
          {
            "name": "totalPayout",
            "type": "u64"
          },
          {
            "name": "mean",
            "type": "u128"
          },
          {
            "name": "squares",
            "type": "u128"
          },
          {
            "name": "classSum",
            "type": "u128"
          },
          {
            "name": "classSquares",
            "type": "u128"
          },
          {
            "name": "variance",
            "type": "u128"
          },
          {
            "name": "deviation",
            "type": "u128"
          },
          {
            "name": "bound",
            "type": "u128"
          },
          {
            "name": "lock",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "side",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "long"
          },
          {
            "name": "short"
          }
        ]
      }
    },
    {
      "name": "sigmaHour",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "hour",
            "type": "i64"
          },
          {
            "name": "opening",
            "type": "u64"
          },
          {
            "name": "lowest",
            "type": "u64"
          },
          {
            "name": "highest",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "signedUpdate",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "venue",
            "type": "string"
          },
          {
            "name": "venueMarket",
            "type": "string"
          },
          {
            "name": "bid",
            "type": "u64"
          },
          {
            "name": "ask",
            "type": "u64"
          },
          {
            "name": "bidDepth",
            "type": "u64"
          },
          {
            "name": "askDepth",
            "type": "u64"
          },
          {
            "name": "readAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "signerApproval",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "expiresAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "strikeClaims",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "strike",
            "type": "u64"
          },
          {
            "name": "aboveOdds",
            "type": "u64"
          },
          {
            "name": "aboveYes",
            "type": "u64"
          },
          {
            "name": "aboveNo",
            "type": "u64"
          },
          {
            "name": "belowYes",
            "type": "u64"
          },
          {
            "name": "belowNo",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "tagAddition",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "tags",
            "type": {
              "vec": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          },
          {
            "name": "expiresAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "tagsAdded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "tags",
            "type": {
              "vec": {
                "array": [
                  "u8",
                  32
                ]
              }
            }
          }
        ]
      }
    },
    {
      "name": "tier",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "one"
          },
          {
            "name": "two"
          },
          {
            "name": "three"
          }
        ]
      }
    },
    {
      "name": "tradeSide",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "buy"
          },
          {
            "name": "sell"
          }
        ]
      }
    },
    {
      "name": "tradingSchedule",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "sessions",
            "type": {
              "vec": {
                "defined": {
                  "name": "session"
                }
              }
            }
          },
          {
            "name": "closures",
            "type": {
              "vec": {
                "defined": {
                  "name": "closure"
                }
              }
            }
          }
        ]
      }
    },
    {
      "name": "twapPrice",
      "docs": [
        "The time weighted average price & conf for a feed over the window [start_time, end_time].",
        "This type is used to persist the calculated TWAP in TwapUpdate accounts on Solana."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "startTime",
            "type": "i64"
          },
          {
            "name": "endTime",
            "type": "i64"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "downSlotsRatio",
            "docs": [
              "Ratio out of 1_000_000, where a value of 1_000_000 represents",
              "all slots were missed and 0 represents no slots were missed."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "twapUpdate",
      "docs": [
        "A time weighted average price account.",
        "This account is used by the Pyth Receiver program to store a TWAP update from a Pyth price feed.",
        "TwapUpdates can only be created after the client has verified the VAAs via the Wormhole contract.",
        "Check out `target_chains/solana/cli/src/main.rs` for an example of how to do this.",
        "",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different TWAP update.",
        "- `twap`: The actual TWAP update."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "twap",
            "type": {
              "defined": {
                "name": "twapPrice"
              }
            }
          }
        ]
      }
    },
    {
      "name": "typicalDailyMovePublished",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "typicalDailyMoveBps",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "vault",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "tokens",
            "type": "pubkey"
          },
          {
            "name": "shareMint",
            "type": "pubkey"
          },
          {
            "name": "lockedShares",
            "type": "pubkey"
          },
          {
            "name": "lpCapital",
            "type": "u64"
          },
          {
            "name": "protocolFees",
            "type": "u64"
          },
          {
            "name": "positionsWorstCase",
            "type": "u64"
          },
          {
            "name": "borrowIndex",
            "type": "u128"
          },
          {
            "name": "borrowRolledAt",
            "type": "i64"
          },
          {
            "name": "startingCapacityUsed",
            "type": "u64"
          },
          {
            "name": "marks",
            "type": {
              "defined": {
                "name": "markTotals"
              }
            }
          },
          {
            "name": "queue",
            "type": {
              "defined": {
                "name": "withdrawalQueue"
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "venue",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "venueChangePosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "market",
            "type": "pubkey"
          },
          {
            "name": "resolver",
            "type": "pubkey"
          },
          {
            "name": "venueClosesAt",
            "type": "i64"
          },
          {
            "name": "closesAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "venueTrades",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "highest",
            "type": "u64"
          },
          {
            "name": "lowest",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "verificationLevel",
      "docs": [
        "Pyth price updates are bridged to all blockchains via Wormhole.",
        "Using the price updates on another chain requires verifying the signatures of the Wormhole guardians.",
        "The usual process is to check the signatures for two thirds of the total number of guardians, but this can be cumbersome on Solana because of the transaction size limits,",
        "so we also allow for partial verification.",
        "",
        "This enum represents how much a price update has been verified:",
        "- If `Full`, we have verified the signatures for two thirds of the current guardians.",
        "- If `Partial`, only `num_signatures` guardian signatures have been checked.",
        "",
        "# Warning",
        "Using partially verified price updates is dangerous, as it lowers the threshold of guardians that need to collude to produce a malicious price update."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "partial",
            "fields": [
              {
                "name": "numSignatures",
                "type": "u8"
              }
            ]
          },
          {
            "name": "full"
          }
        ]
      }
    },
    {
      "name": "volatility",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "sigma",
            "type": "u64"
          },
          {
            "name": "lowestAllowed",
            "type": "u64"
          },
          {
            "name": "highestAllowed",
            "type": "u64"
          },
          {
            "name": "updatedAt",
            "type": "i64"
          },
          {
            "name": "hours",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "sigmaHour"
                  }
                },
                25
              ]
            }
          }
        ]
      }
    },
    {
      "name": "volatilityPublished",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feed",
            "type": "pubkey"
          },
          {
            "name": "volatility",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "withdrawalCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "request",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "withdrawalPaid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "request",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "withdrawalQueue",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "head",
            "type": "u64"
          },
          {
            "name": "nextId",
            "type": "u64"
          },
          {
            "name": "queued",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "withdrawalRequest",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "requestedAt",
            "type": "i64"
          },
          {
            "name": "readyAt",
            "type": "i64"
          },
          {
            "name": "minAmount",
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "withdrawalRequested",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "request",
            "type": "pubkey"
          },
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "shares",
            "type": "u64"
          },
          {
            "name": "readyAt",
            "type": "i64"
          },
          {
            "name": "minAmount",
            "type": {
              "option": "u64"
            }
          }
        ]
      }
    },
    {
      "name": "withdrawalSkipped",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pool",
            "type": "pubkey"
          },
          {
            "name": "request",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
