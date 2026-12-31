**TL;DR:** Below you will find three extremely tiny chess engines, built on neural networks and with no search at all, that aim to match typical amateur human performance. By extremely tiny, I mean:

- **25 KB** for 1400 Elo
- **79 KB** for 1800 Elo
- **188 KB** for 2100 Elo

These ratings were measured in games against Stockfish at limited strength, so take them as approximate when comparing with human ones.

But before that, I will smother you with a human-to-human story about why staring at the raw bytes of these weights had such a profound impact on me. You can skip it and [jump straight to the board](#play), followed by the "Look inside the model" part.

## A brain in a school notebook

As a child, I found the [cover of *Asterix and Cleopatra*](https://upload.wikimedia.org/wikipedia/en/3/3a/Asterixcover-6.jpg) super funny, because it proudly announced that 14 litres of ink, 62 soft pencils and 1,984 sheets of paper went into its creation. If you were to write down the weights of the 25 KB model in hexadecimal, they would fill about 17 typed pages. That makes it something tangible: you could copy all of its chess intelligence by hand into a single school notebook. Even the 2100 model would fit, if the notebook were a thick one.

## The boy who was good at chess

But there is a more fundamental part. I have always had a love-hate relationship with chess. My parents and my grandpa noticed quite early that I had some talent for pattern recognition, so they sent me to chess school when I was about four. I was bored to death there for a month or two before they transferred me to other, more physical sports. Somehow, though, "I am good at chess" got engraved into my identity. I was never able to beat my grandpa, who was a chess master, but I was generally better than my peers and the grown-ups around us.

Then, at the very beginning of high school, at the very first after-school party, someone started talking about chess. As a 15-year-old, I saw this as an opportunity to brag about being kind of good at it, probably hoping that some girl would be impressed by this needless piece of information. One of the guys in the group, who would later become a very good friend, said: "Hey, so am I. Wanna play sometime?" The host offered to bring out a chess set, and the game was on.

My opponent was a much better show-off than I was (and, as it would turn out, he had the skill to back it up). He said he didn't need to sit at the board. He would play without looking at it, and someone could just move the pieces and tell him my moves.

At that point, I got scared. I had put myself in the stupidest possible position: zero chance of impressing anyone with my chess skills, and a very high probability of embarrassing myself by having this guy wipe the floor with me in front of everybody.

And of course, he did. I held my ground for a while, so it wasn't mate in under 10 moves, but everyone in the room got to watch a guy brag about an irrelevant skill and then get his ass kicked.

## 1400, 1800, 2100

Everyone else forgot about it within five days. I, instead, spent most of high school playing chess online, on [Yahoo! Chess](https://www.chess.com/terms/yahoo-chess) and something called [uChess](https://www.uchess.com) (this was around 2003–2005). My starting rating turned out to be about 1400, which is, not accidentally, the target of the smallest model. Over the years I slowly climbed to 1800 in the stupidest possible way: by playing piles of one- and two-minute bullet games. Then, during my university days, I got the idea of reaching 2100, the target of the third model. I touched the low 2000s at one point, but I never hit the 2100 mark.

I always knew that obsessing over ratings, in chess as in most things in life, is just foolish vanity, a lack of self-respect and a need for external validation. I also knew that chess is in no way a measure of general intelligence, and that it rewards a very narrow skill: pattern recognition. And still, there were so many times when I asked myself "Am I really this stupid?" after being beaten by some random person on the other side of the globe.

## What the models actually do

Each model takes in the state of the board, pushes it through its 25 to 188 KB of weights (just a long series of multiplications and additions), and outputs the next move. There is none of the search that old-school engines do, where they try each possible move, look at the resulting board, and repeat that many moves deep with the help of a bunch of hard-coded heuristics.

There are no heuristics here either, and nobody ever explained the rules to the models. The program around them only filters out illegal suggestions, and those are rare: the smallest model's first choice is illegal about once in 100 positions, the largest one's about once in 2,000. Everything else is just raw bytes that managed to capture the patterns of chess by looking at tens of millions of positions from the [Lichess evaluation database](https://database.lichess.org/#evals) and by imitating a larger model.

## So, are you smarter than a fruit fly larva?

Neural networks got their name from their resemblance to biological ones, and a parameter in a neural network maps, very loosely, to a synapse in a brain. Here is how they compare:

| | Neurons | Synapses or parameters |
|---|---:|---:|
| [Human brain](https://bri.ucla.edu/brain-fact/billions-of-neurons-trillions-of-synapses/) | about 86 billion | about 100 trillion |
| [Adult fruit fly](https://www.nature.com/articles/s41586-024-07558-y) | about 139,000 | about 50 million |
| [Fruit fly larva](https://www.science.org/doi/10.1126/science.add9330) | 3,016 | 548,000 |
| 2100 model | – | 288,216 |
| 1400 model | – | 26,268 |

The human figures are rough estimates, but both fruit fly brains have been mapped in full. The larva has about twice as many synapses as the 2100 model has parameters, and about 20 times as many as the 1400 model.

I think I have outgrown the need to chase a score on some chess or programming site. Even so, it feels weirdly freeing that my whole chess journey can be compressed into less than 200 KB.

Thanks for reading! The actual models are below, along with the "Look inside the model" visualization, where you can see what happens inside them at every step.
