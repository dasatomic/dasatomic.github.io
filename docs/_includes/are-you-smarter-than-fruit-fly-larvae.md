**TL;DR:** Below you will find extremely tiny, neural-network-based, no-search chess engines that aim to match typical amateur human performance. When I say extremely tiny, I mean:

- **25 KB** for 1400 Elo
- **79 KB** for 1800 Elo
- **188 KB** for 2100 Elo

But before that, I will smother you with a human-to-human story about why staring at the raw bytes of these weights had such a profound impact on me. You can skip it and [jump to the board](#play), followed by the "Look inside the model" part.

As a child, I found the [cover of *Asterix and Cleopatra*](https://upload.wikimedia.org/wikipedia/en/3/3a/Asterixcover-6.jpg) super funny because it listed how much ink, pencils and paper were spent during its creation. If you were to write down the weights of the 25 KB model in hexadecimal, they would fit on about 17 pages. So this is something very tangible: all the intelligence there is in the 1400–2100 range can be written by hand into a single (thick) school notebook.

But the more fundamental part: I always had a love-hate relationship with chess. My parents and my grandpa noticed at a pretty young age that I had some talent for pattern recognition, so they pushed me into chess school when I was about four. I was bored to death there for a month or two before they transferred me to other, more physical sports, but somehow it got engraved in my identity that I am good at chess. I was never able to beat my grandpa (a chess master), but I was generally better than my peers and the grown-ups around us.

Then, at the very beginning of high school, at the very first after-school party, someone started talking about chess. As a 15-year-old, I saw this as an opportunity to brag about being kind of good at it, probably hoping that some girl would be impressed by this needless information. One of the group, who would become a very good friend of mine, said: "Hey, so am I. Wanna play sometime?" The host offered to bring a chess set, and the game was set.

My opponent was a much better show-off than I was (plus, as it would turn out, he had the skill to back it up). He said he didn't need to sit at the board. He would play without looking at it, so someone could just move the pieces and tell him my moves.

At that point, I got scared. I had put myself in the stupidest position: zero chance of impressing anyone with my chess skills, and a very high probability of embarrassing myself by having this guy wipe the floor with me in front of everybody.

And of course, the latter happened. I held my ground for a while, so it wasn't mate in under 10 moves, but everyone in the room saw the story of a guy bragging about some irrelevant skill and then getting his ass kicked.

Then, instead of forgetting about it, as everyone else did after five days, I spent most of high school playing chess online, on [Yahoo! Chess](https://www.chess.com/terms/yahoo-chess) and something called [uChess](https://www.uchess.com) (this was around 2003–2005). My starting rating was about 1400, which is, not accidentally, the target of the smallest model. Over the years, I slowly climbed to 1800 in the stupidest possible way: playing a bunch of 1–2 minute bullet games. Then, during my university days, I had the idea of getting to 2100 (the third model). I touched the low 2000s at one point, but was never able to hit the 2100 mark.

I always knew that the obsession with ratings, for most things in life, is just foolish vanity, a lack of self-respect and a need for external validation. I also knew that chess is in no way a measure of general intelligence, and that it represents a very narrow skill: pattern recognition. But still, there were so many times when I asked myself "Am I so stupid?" after getting beaten by some random person on the other side of the globe.

Now, about the models. They just take in the state of the board, drive it through these thousands of bytes of multiplications, and output the next move. There is no search like in old-school engines (take each possible move, look at the board after it, and repeat that many moves ahead with a bunch of hard-coded heuristics). There are also no heuristics, and nobody explained the legal moves to them. It is just raw bytes that managed to capture the patterns of chess by looking at positions from the [Lichess evaluation database](https://database.lichess.org/#evals) and imitating a larger model.

Neural networks got their name from their resemblance to biological ones, and a parameter in a neural network very loosely maps to a synapse. The human brain is thought to have [around 86 billion neurons and 100 trillion synapses](https://bri.ucla.edu/brain-fact/billions-of-neurons-trillions-of-synapses/). The brain of a fruit fly, which has been fully mapped, has [about 139,000 neurons and 50 million synapses](https://www.nature.com/articles/s41586-024-07558-y). A fruit fly larva has [3,016 neurons and 548,000 synapses](https://www.science.org/doi/10.1126/science.add9330). Our 1400 model has 26,268 parameters and the 2100 one has 288,216: about 20 times and 2 times fewer than the larva has synapses.

Even though I think I have outgrown the need to chase a score on some chess or programming site, it still feels weirdly freeing that my chess journey can be compressed into less than 200 KB.

Thanks for reading! You can find the actual models below, with the "Look inside the model" visualization to see what is happening inside them.
