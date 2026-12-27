# The Australian food table

`ausnut2023.json` is AUSNUT 2023, the food composition table behind Australia's
national nutrition survey: 3,741 foods, per 100 g, with real portion weights.

© Food Standards Australia New Zealand. Licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Source files:
https://www.foodstandards.gov.au/science-data/food-nutrient-databases/ausnut/data-files
Changes made: columns Nova does not use were left out, kilojoules were turned
into kilocalories (÷ 4.184), and descriptions were shortened. FSANZ does not
endorse Nova or this use.

Rebuild: `python3 server/scripts/build-ausnut.py <folder with the three .xlsx files>`

Fields: id (public food key), n (name), k (kcal, dietary fibre counted), p, c
(available carbohydrate, fibre NOT counted, as on an Australian label), f, fb
(fibre), s (sugars), na (sodium, mg), a (alcohol, g), g (food group), d
(description), sg (specific gravity), m (measures: [words, grams]).
