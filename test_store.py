import unittest,sqlite3
from relay import exchange
class Test(unittest.TestCase):
    def test_switch(self):
        db=sqlite3.connect(':memory:')
        def req(id,base,body='',take=False):
            return exchange(db,dict(device=id,base=base,body=body,take=take))
        blob='a'*80
        self.assertEqual(req('desktop',0,blob)['rev'],1)
        self.assertEqual(req('v3',0,blob)['error'],'stale')
        self.assertEqual(req('v3',1,blob)['error'],'busy')
        self.assertEqual(req('v3',1,blob,True)['rev'],2)
        self.assertEqual(req('desktop',1,blob)['error'],'stale')
        self.assertEqual(req('desktop',1)['device'],'v3')
        self.assertEqual(exchange(db,{'history':True})['items'][1]['rev'],1)
